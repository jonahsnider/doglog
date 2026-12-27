# Build DogLog Studio for Android

## Run on a phone or emulator

Use JDK 21, Rust, the workspace dependencies, and an Android SDK with command-line tools. Set `JAVA_HOME` and `ANDROID_HOME`. Use an ARM64 or x86-64 device running Android 9 or later with an up-to-date Android System WebView.

From `studio`, run

```sh
"$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" "platforms;android-37.1" "build-tools;36.0.0" "platform-tools" "ndk;28.2.13676358"
rustup target add aarch64-linux-android x86_64-linux-android
pnpm android:build
pnpm android:test
"$ANDROID_HOME/platform-tools/adb" install -r android/build/outputs/apk/debug/Studio-debug.apk
```

Open Studio Dev (`studio.doglog.debug`). To work in Android Studio, open the `android` directory after running `pnpm android:generate`. Repeat generation after cleaning the build directory or changing the mobile renderer or Rust sources.

## Check the app

1. Save a robot log with voltage data on the device and disconnect from the internet before first launch. On a phone, check that the dashboard list and bottom navigation appear. On a tablet, use the list beside the dashboard. Choose Add a source → Open log and select the file. On the dashboard, tap Browse entries, search for voltage, scrub the timeline, tap two signals, then uncheck one. Verify that only the checked signal appears in the target pane. Relaunch and reopen the file and saved dashboard.
2. In Logs, open a log in place. On a phone, use the toolbar arrow to return to the list. Visit Logs, then switch back to Dashboards and reopen the selected dashboard. Check that the same pane and playback position appear. Close the file from Sources and reopen it from Recently opened. Open another log to compare them.
   - With playback paused on a split dashboard, narrow the window until one pane fills the screen. Check that the bottom bar stays hidden, then widen the window until the rail returns. Check that both panes reappear at the same playback position.
3. Join the robot's Wi-Fi. In Dashboards, choose Add a source → Connect to robot and enter a team number or IPv4 address. Check live values, pause playback, return to live data, and save a recording.
4. In Logs, choose Download logs from robot. Select a run or individual files. Switch apps during the transfer and verify progress on return. Resume an interrupted transfer and open the result from Downloads. Check that downloads pause while the robot is enabled.
5. Select Cloud in the bottom bar or navigation rail. Sign in, verify team access, and check shared dashboards, team logs, and explicit uploads from the file picker and an open local source. Check that opening a remote log leaves no permanent copy unless you download it.

## Release on Play

Include these instructions for reviewers in Play Console. Provide access to Cloud separately.

> [Open a match in Studio](https://doglog.studio/open?url=https%3A%2F%2Fdoglog.dev%2Fdemo%2FFRC_20251109_211045__E2.wpilogxz) to try log analysis without a robot or account. Tap Open to confirm the URL. If the link opens in a browser, open Logs in Studio, tap the arrow next to Open log and choose Open from URL. Paste `https://doglog.dev/demo/FRC_20251109_211045__E2.wpilogxz` and tap Open. Tap Browse entries to explore signals and scrub through the match.

The release package keeps `studio.doglog`. Local dashboards and sessions from the former browser app stay in the browser. Sign in again to access team dashboards.

Update `versionName` in `build.gradle.kts` for a release. Changes under `studio/android` on `main` trigger the Studio Android workflow. Run it manually on `main` to release changes confined to shared code. CI assigns an increasing version code, signs the bundle, and publishes it to internal and closed testing.

The workflow signs with these repository secrets:

- `ANDROID_UPLOAD_KEYSTORE`: the base64-encoded upload keystore, with the key under the `upload` alias
- `ANDROID_UPLOAD_KEYSTORE_PASSWORD`: the keystore password
- `ANDROID_UPLOAD_KEY_PASSWORD`: the `upload` key's password

It uploads as the `play-publisher@doglog-515716.iam.gserviceaccount.com` service account, which has release permissions in Play Console. Workflows on `main` impersonate it through the `github` workload identity pool in the `doglog-515716` Google Cloud project, so no service account key is stored.
