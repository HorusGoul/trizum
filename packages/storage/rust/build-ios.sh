#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"
libraries=()
for arch in $ARCHS; do
  case "$PLATFORM_NAME:$arch" in
    iphoneos:arm64) target=aarch64-apple-ios ;;
    iphonesimulator:arm64) target=aarch64-apple-ios-sim ;;
    iphonesimulator:x86_64) target=x86_64-apple-ios ;;
    *) echo "Unsupported iOS target: $PLATFORM_NAME $arch" >&2; exit 1 ;;
  esac
  cargo rustc --locked --release --target "$target" --lib --crate-type staticlib
  libraries+=("target/$target/release/libtrizum_storage.a")
done
xcrun lipo -create "${libraries[@]}" -output "$BUILT_PRODUCTS_DIR/libtrizum_storage.a"
