# Release DogLog Studio for iOS

Testers get the iOS app (`studio.doglog`, App Store Connect app ID `6845912832`) through TestFlight. Upload builds from a Mac where Xcode is signed in to team `W8SSFFCVLR`, so Xcode can create the distribution certificate and profile.

## Versions

The marketing version stays at `0.1.x` until Studio's first Stable release. Bump the patch when testers should see a new version. The build number goes up by one with every upload, across all versions, so check TestFlight for the last one. Pass both at build time, which leaves the version in `tauri.conf.json` to Release Please.

## Build and upload

From `studio/`:

```sh
VITE_CONVEX_URL=https://convex.doglog.studio pnpm tauri ios build --archive-only --ci \
  --config '{"version":"0.1.1","bundle":{"iOS":{"bundleVersion":"2"}}}'
xcodebuild -exportArchive -allowProvisioningUpdates \
  -archivePath src-tauri/gen/apple/build/doglog-studio_iOS.xcarchive \
  -exportOptionsPlist src-tauri/gen/apple/ExportOptions-upload.plist \
  -exportPath "$(mktemp -d)"
git checkout -- src-tauri/gen/apple/doglog-studio_iOS/Info.plist
```

The build writes the version into the generated `Info.plist`, so the last command resets it. `ExportOptions-upload.plist` signs for the App Store and uploads, while `tauri ios build` and `tauri ios run` use `ExportOptions.plist`.

Apple takes 5 to 30 minutes to process an upload and allows about 20 uploads per app per day. Testers can't install a build until its export compliance question is answered in TestFlight.

## TestFlight groups

- Internal testers get every build without review.
- Alpha testers is the external group with the public link. Add each build to it. Beta App Review must approve the first build of each marketing version, usually within a day, and the public link turns away new testers until then.

Reviewers have no robot, so the review notes link a demo match log: `https://doglog.studio/open?url=https://doglog.dev/demo/FRC_20250727_235138__E14.wpilogxz`. The docs site serves it from `web/public/demo/` with CORS.

## Keep the iOS app off Macs

Macs use the desktop app, so the iOS app shouldn't install on Apple silicon Macs. The project hides Xcode's Designed for iPad destination, but the build can't block installs. App Store Connect controls that:

- In Pricing and Availability, under iPhone and iPad Apps on Apple Silicon Mac, keep "Make this app available" off.
- In each TestFlight group's settings, keep testing on Apple silicon Macs off, including in new groups.

## CI

The Studio iOS workflow only lints, so no workflow uploads builds yet. A runner has no Xcode account, so an upload workflow needs an App Store Connect API key with the Admin role to create the distribution certificate. Pass it to Tauri with `APPLE_API_KEY`, `APPLE_API_ISSUER`, and `APPLE_API_KEY_PATH`, export with `--export-method app-store-connect`, and upload the IPA with `xcrun altool --upload-package`. Don't combine those variables with `--archive-only`: Tauri then skips signing, and the archive loses its associated domains and Sign in with Apple entitlements. Run uploads nightly or on demand to stay under the daily limit.
