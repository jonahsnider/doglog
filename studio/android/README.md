# Build DogLog Studio for Android

The Android package (`studio.doglog`) opens the deployed Studio PWA at `https://doglog.studio/`. It doesn't embed the local Studio build.

## Build and install a test APK

Use JDK 17 or 21 and an Android SDK with Android 16 (API 36) and Build Tools 36.0.0 installed. Set `JAVA_HOME` and `ANDROID_HOME` to their installation paths.

From `studio/`, build and install on a running emulator or a phone with USB debugging enabled:

```sh
pnpm android:build
"$ANDROID_HOME/platform-tools/adb" install -r android/build/app/build/outputs/apk/debug/app-debug.apk
```

Bubblewrap regenerates the Gradle project in the ignored `android/build/` directory. Change `android/twa-manifest.json`, not the generated files. Gradle signs the APK with the local debug key. The site won't trust that key, so the test APK opens in a browser Custom Tab with an address bar. Uninstall the debug APK before installing a copy signed with a release key.

## Prepare a Play release

Increment `appVersionCode` for each new Play upload and update `appVersion` in `android/twa-manifest.json`. From `studio/`, generate a release bundle and sign it with the Play upload key:

```sh
pnpm android:generate
android/build/gradlew -p android/build bundleRelease
"$JAVA_HOME/bin/jarsigner" -keystore "~/keystores/upload-keystore.jks" \
  -signedjar android/build/doglog-studio.aab \
  android/build/app/build/outputs/bundle/release/app-release.aab "upload"
```
