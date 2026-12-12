#!/bin/sh
set -eu

image=${1:?Usage: smoke-container.sh IMAGE}
stage=$(mktemp -d)
volume=
container=

cleanup() {
    result=$?
    if [ -n "$container" ]; then
        if [ "$result" -ne 0 ]; then
            docker logs "$container" >&2 || true
        fi
        docker rm -f "$container" >/dev/null || true
    fi
    if [ -n "$volume" ]; then
        docker volume rm "$volume" >/dev/null || true
    fi
    rm -rf -- "$stage"
}
trap 'cleanup' EXIT
trap 'exit 1' HUP INT TERM

http() {
    curl --fail-with-body --silent --show-error --max-time 15 --noproxy localhost "$@"
}

start_container() {
    container=$(docker create --env "APP_KEY=$app_key" \
        --mount "type=volume,source=$volume,target=/app/storage" \
        --publish 127.0.0.1::8000 "$image")
    docker start "$container" >/dev/null
    binding=$(docker port "$container" 8000/tcp)
    base_url="http://localhost:${binding##*:}"

    for attempt in $(seq 1 45); do
        if http --max-time 2 "$base_url/up" >/dev/null 2>&1; then
            return
        fi
        if [ "$(docker inspect --format '{{.State.Running}}' "$container")" != true ]; then
            break
        fi
        sleep 1
    done
    printf '%s\n' 'Rustbucket did not become ready.' >&2
    exit 1
}

check_migrations() {
    docker exec "$container" /app/rustbucket migrate:status > "$stage/migrations"
    cat "$stage/migrations"
    awk '$NF == "ran" { ran++ }
        /[[:space:]]pending([[:space:],]|$)/ { pending++ }
        END { exit (!ran || pending) }' "$stage/migrations"
}

check_login_assets() {
    http --cookie-jar "$stage/cookies" "$base_url/login" > "$stage/login"
    grep -Fq 'data-page="app"' "$stage/login"
    grep -Eo '/build/assets/[[:alnum:]_.-]+\.(js|css)' "$stage/login" | sort -u > "$stage/assets"
    grep -Eq '\.js$' "$stage/assets"
    grep -Eq '\.css$' "$stage/assets"
    while IFS= read -r asset; do
        status=$(http --output "$stage/asset" --write-out '%{http_code}' "$base_url$asset")
        test "$status" = 200
        test -s "$stage/asset"
    done < "$stage/assets"
}

create_admin() {
    python3 - "$container" "$email" "$password" <<'PY'
import errno
import os
import select
import subprocess
import sys
import time

container, email, password = sys.argv[1:]
answers = iter([
    (b"Name", "Release smoke"),
    (b"Email address", email),
    (b"Password", password),
    (b"Confirm password", password),
])
terminal, child = os.openpty()
with subprocess.Popen(
    ["docker", "exec", "-it", container, "/app/rustbucket", "app:user:create"],
    stdin=child, stdout=child, stderr=child,
) as process:
    os.close(child)
    try:
        prompt, answer = next(answers)
        output = b""
        deadline = time.monotonic() + 30
        while True:
            timeout = max(0, deadline - time.monotonic())
            if not select.select([terminal], [], [], timeout)[0]:
                sys.exit(f"Account creation timed out waiting for {prompt!r}: {output!r}")
            try:
                chunk = os.read(terminal, 4096)
            except OSError as error:
                if error.errno != errno.EIO:
                    raise
                break
            if not chunk:
                break
            output += chunk
            if prompt and prompt in output:
                os.write(terminal, answer.encode() + b"\r")
                prompt, answer = next(answers, (None, None))
                output = b""
        if process.wait(timeout=1) or prompt:
            sys.exit(f"Account creation failed: {output!r}")
    finally:
        if process.poll() is None:
            process.kill()
        os.close(terminal)
PY
}

sign_in() {
    xsrf_token=$(awk '$6 == "XSRF-TOKEN" { print $7 }' "$stage/cookies" |
        python3 -c 'import sys; from urllib.parse import unquote; print(unquote(sys.stdin.read().strip()))')
    test -n "$xsrf_token"
    http --cookie "$stage/cookies" --cookie-jar "$stage/cookies" \
        --header 'Accept: application/json' --header "X-XSRF-TOKEN: $xsrf_token" \
        --data-urlencode "email=$email" --data-urlencode "password=$password" "$base_url/login" |
        jq -e --arg email "$email" '.email == $email and .is_admin' >/dev/null
}

app_key="base64:$(openssl rand -base64 32)"
email=release-smoke@example.com
password=$(openssl rand -hex 24)
volume=$(docker volume create)

start_container
check_migrations
check_login_assets
create_admin
sign_in
docker stop --timeout 30 "$container" >/dev/null
docker rm "$container" >/dev/null
container=

start_container
check_migrations
http --cookie "$stage/cookies" --header 'Accept: application/json' "$base_url/user" |
    jq -e --arg email "$email" '.email == $email and .is_admin' >/dev/null
check_login_assets
sign_in
printf '%s\n' 'Release image passed migrations, login assets, and persistence after container recreation.'
