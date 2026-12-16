#!/bin/sh
set -eu

project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)
stage=$(mktemp -d /tmp/rustbucket-build.XXXXXXXX)
trap 'rm -rf -- "$stage"' EXIT
trap 'exit 1' HUP INT TERM

source_cargo_home=${CARGO_HOME:-"$HOME/.cargo"}
mkdir -p "$stage/cargo-home/registry"
for cache_dir in cache index; do
    if [ -d "$source_cargo_home/registry/$cache_dir" ]; then
        cp -R "$source_cargo_home/registry/$cache_dir" "$stage/cargo-home/registry/"
    fi
done

mkdir "$stage/source"
for source in Cargo.toml Cargo.lock rust-toolchain.toml build.rs src database resources; do
    cp -R "$project/$source" "$stage/source/"
done

patch_registry_source() {
    if ! awk -v original="$2" -v replacement="$3" '
        $0 == original { $0 = replacement; matches++ }
        { print }
        END { exit (matches != 1) }
    ' "$1" > "$stage/source.tmp"; then
        printf 'Expected one matching source line in %s\n' "$1" >&2
        exit 1
    fi
    mv "$stage/source.tmp" "$1"
}

(
    cd "$stage/source"
    export CARGO_HOME="$stage/cargo-home" CARGO_TARGET_DIR="$stage/target" CARGO_BUILD_BUILD_DIR="$stage/target"
    cargo metadata --locked --format-version 1 > /dev/null

    # Laravel 0.4.0 stores these paths as literals that trim-paths cannot remap.
    # Work on disposable registry copies and leave the installed crates intact.
    for file in "$CARGO_HOME"/registry/src/*/laravel-rust-macros-*/src/embed.rs; do
        patch_registry_source "$file" \
            '    let directory = path_string(&directory)?;' \
            '    let directory = format!("/cargo/embedded/{relative}");'
    done
    for file in "$CARGO_HOME"/registry/src/*/laravel-rust-core-*/src/error.rs; do
        patch_registry_source "$file" \
            '        let core_manifest = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));' \
            '        let core_manifest = std::path::Path::new("/cargo/laravel-rust-core");'
    done

    cargo build --locked --release --bin rustbucket "$@"
)

artifact="$stage/target/release/rustbucket"
strings -a "$artifact" > "$stage/strings"
for prefix in "$project" "$HOME" "$source_cargo_home" "$stage" "$(cd -- "$stage" && pwd -P)"; do
    case "${prefix%/}" in
        /*) ;;
        *) continue ;;
    esac
    if grep -Fq -- "${prefix%/}" "$stage/strings"; then
        printf '%s\n' 'Refusing to export a binary with local build paths.' >&2
        exit 1
    fi
done

mkdir -p "$project/target/release"
install -m 755 "$artifact" "$stage/rustbucket"
mv -f -- "$stage/rustbucket" "$project/target/release/rustbucket"
printf '%s\n' 'Built target/release/rustbucket'
