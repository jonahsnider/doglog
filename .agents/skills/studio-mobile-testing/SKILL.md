---
name: studio-mobile-testing
description: Use when building or testing Studio on iOS or Android devices and simulators.
---

# Test Studio on mobile

Run commands from `studio`. Use `agent-device` or Safari WebDriver MCP on simulators. Both debug builds install as Studio Dev (`studio.doglog.debug`).

## iOS

- `pnpm ios:build` regenerates the project and uses shared xcslot simulator build slots.
- Before Xcode or tests, run `pnpm ios:generate` after renderer changes or Swift file additions. Open `ios/Studio.xcodeproj` with the Studio scheme.
- `pnpm ios:test -destination 'platform=iOS Simulator,name=<simulator name>'` requires a generated project.
- Format with `swift format --in-place --recursive <path>`. Hooks and CI only check formatting.

## Android

`pnpm android:build` includes generation. Run `pnpm android:test` for unit tests. See the [Android guide](../../../studio/android/README.md) for setup, installation and device checks.
