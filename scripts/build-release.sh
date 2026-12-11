#!/bin/sh
set -eu

project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
stage=$(mktemp -d /tmp/rustbucket-build.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 1' HUP INT TERM

# Laravel embeds some source locations as string literals outside Cargo's remapping.
mkdir "$stage/source"
for path in Cargo.toml Cargo.lock rust-toolchain.toml build.rs src database resources; do
    cp -R "$project/$path" "$stage/source/"
done

(
    cd "$stage/source"
    CARGO_HOME="$stage/cargo-home" \
        CARGO_TARGET_DIR="$stage/target" \
        CARGO_BUILD_BUILD_DIR="$stage/target" \
        cargo build --locked --release --bin rustbucket "$@"
)

artifact="$stage/target/release/rustbucket"
strings -a "$artifact" > "$stage/strings"
if grep -Fq -- "$project/" "$stage/strings" || grep -Fq -- "$HOME/" "$stage/strings"; then
    printf '%s\n' 'Refusing to export a binary with paths from the original build machine.' >&2
    exit 1
fi

mkdir -p "$project/target/release"
install -m 755 "$artifact" "$project/target/release/rustbucket"
printf '%s\n' 'Built target/release/rustbucket'
