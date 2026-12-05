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

## Release on Play

Testers get Studio updates from the website, so the Play package only needs a new release when `android/twa-manifest.json` changes. Update `appVersion`, the version name testers see, in the same commit. CI sets `appVersionCode` from the workflow's run number, so leave it at 1. When the change reaches `main`, the `Studio Android` workflow builds the bundle, signs it with the Play upload key, and releases it to internal and closed testing. Internal testers get it within minutes. Closed testers get it after Play reviews the release.

The workflow signs with these repository secrets:

- `ANDROID_UPLOAD_KEYSTORE`: the base64-encoded upload keystore, with the key under the `upload` alias
- `ANDROID_UPLOAD_KEYSTORE_PASSWORD`: the keystore password
- `ANDROID_UPLOAD_KEY_PASSWORD`: the `upload` key's password

It uploads as the `play-publisher@doglog-515716.iam.gserviceaccount.com` service account, which has release permissions in Play Console. Workflows on `main` impersonate it through the `github` workload identity pool in the `doglog-515716` Google Cloud project, so no service account key is stored.
