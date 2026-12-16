#!/bin/sh
set -eu
cd "$SRCROOT/native"
export PATH="$HOME/.cargo/bin:$PATH"
profile=debug
flag=
if [ "$CONFIGURATION" = Release ]; then profile=release; flag=--release; fi
set --
for arch in $ARCHS; do
  case "$PLATFORM_NAME-$arch" in
    iphoneos-arm64) target=aarch64-apple-ios ;;
    iphonesimulator-arm64) target=aarch64-apple-ios-sim ;;
    iphonesimulator-x86_64) target=x86_64-apple-ios ;;
    *) echo "Unsupported architecture $PLATFORM_NAME-$arch"; exit 1 ;;
  esac
  cargo build --locked --target "$target" $flag
  set -- "$@" "target/$target/$profile/libstudio_ios.a"
done
xcrun lipo -create "$@" -output "$BUILT_PRODUCTS_DIR/libstudio_ios.a"
