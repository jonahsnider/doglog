#!/bin/sh
set -eu
cd "$CI_PRIMARY_REPOSITORY_PATH"

export HOMEBREW_NO_AUTO_UPDATE=1
brew install node@26 pnpm xcodegen
PATH="$(brew --prefix node@26)/bin:$HOME/.cargo/bin:$PATH"

# The native build phase uses the toolchain pinned in rust-toolchain.toml.
curl -fsSL https://sh.rustup.rs -o "$TMPDIR/rustup-init.sh"
sh "$TMPDIR/rustup-init.sh" -y --profile minimal --default-toolchain none --no-modify-path
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios

pnpm install --frozen-lockfile
cd studio
pnpm ios:generate
xcodebuild -resolvePackageDependencies -onlyUsePackageVersionsFromResolvedFile -project ios/Studio.xcodeproj -scheme Studio
