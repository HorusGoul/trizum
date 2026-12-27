#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
export PATH="$HOME/.cargo/bin:$PATH"
out=$1
ndk=$2
case "$(uname -s)" in
  Darwin) host=darwin-x86_64 ;;
  Linux) host=linux-x86_64 ;;
  *) echo "Unsupported Android build host" >&2; exit 1 ;;
esac
bin="$ndk/toolchains/llvm/prebuilt/$host/bin"

build() {
  local abi=$1 target=$2 compiler=$3
  local env_target
  env_target=$(echo "$target" | tr '[:lower:]-' '[:upper:]_')
  local cc="$bin/${compiler}24-clang"
  env "CARGO_TARGET_${env_target}_LINKER=$cc" \
      "CC_${target//-/_}=$cc" "AR_${target//-/_}=$bin/llvm-ar" \
      "CARGO_TARGET_${env_target}_RUSTFLAGS=-C link-arg=-Wl,-z,max-page-size=16384" \
      cargo build --locked --release --target "$target"
  mkdir -p "$out/$abi"
  cp "target/$target/release/libtrizum_storage.so" "$out/$abi/"
}

build arm64-v8a aarch64-linux-android aarch64-linux-android
build armeabi-v7a armv7-linux-androideabi armv7a-linux-androideabi
build x86_64 x86_64-linux-android x86_64-linux-android
build x86 i686-linux-android i686-linux-android
