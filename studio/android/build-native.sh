#!/bin/sh
set -eu
cd "$(dirname "$0")"
ndk=${ANDROID_NDK_HOME:-$ANDROID_HOME/ndk/28.2.13676358}
bin=$(echo "$ndk"/toolchains/llvm/prebuilt/*/bin)
export AR="$bin/llvm-ar"
export CARGO_TARGET_DIR="$PWD/build/rust"
for abi in arm64-v8a x86_64; do
    case $abi in
        arm64-v8a) target=aarch64-linux-android ;;
        x86_64) target=x86_64-linux-android ;;
    esac
    compiler="$bin/${target}28-clang"
    env "CC_$(echo "$target" | tr - _)=$compiler" cargo build --manifest-path ../ios/native/Cargo.toml --locked --release --target "$target"
    mkdir -p "build/jni/$abi"
    "$compiler" -g -Wl,--build-id -shared -Wl,-z,max-page-size=16384 -Wl,--exclude-libs,ALL -I../ios/native src/main/native.c \
        "$CARGO_TARGET_DIR/$target/release/libstudio_ios.a" -ldl -llog -lm -o "build/jni/$abi/libstudio.so"
done
