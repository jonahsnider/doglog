# DogLog Studio for iOS

The SwiftUI app targets iOS 18 and later. Release uses the Studio bundle ID (`studio.doglog`). Debug installs as Studio Dev (`studio.doglog.debug`) with its own files and preferences.

## Run

From `studio`, with the workspace dependencies, Xcode, XcodeGen, and Rust installed, run

```sh
rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios
pnpm ios:generate
open ios/Studio.xcodeproj
```

Choose the Studio scheme and an iPhone simulator, then run. Run `pnpm ios:generate` again after changing the renderer, web assets, project settings, or source file list.

For a simulator build without opening Xcode, use `pnpm ios:build`. After generation, run tests with `pnpm ios:test -destination 'platform=iOS Simulator,name=iPhone 18 Pro'`, substituting an installed simulator.

## Internal TestFlight builds

The Studio iOS workflow queues app and renderer changes pushed to `main`. After the simulator tests pass, it creates an unsigned archive for `studio.doglog`. Xcode signs the app during export and uploads it for internal testing only. This avoids creating a development certificate on each fresh runner. The workflow uses `0.1.1` as the marketing version and the workflow run number as the build number. Pull requests only run checks.

Set these repository secrets for an App Store Connect team key with access to automatic signing and uploads for team `W8SSFFCVLR`. The workflow fails on pushes to `main` if any are missing.

- `APPLE_API_KEY` holds the key ID.
- `APPLE_API_ISSUER` holds the issuer ID.
- `APPLE_API_KEY_P8` holds the full text of the private key file, including its header and footer.

After processing, check TestFlight for export compliance questions and confirm automatic distribution is enabled for the internal group. If an upload fails, check whether Apple already received that build before retrying. A rerun uses the same build number.

## Release candidates

For an external build, manually run Studio iOS on `main` with the release candidate option. It uploads to App Store Connect without the internal-only restriction. It doesn't submit to review or select testers. Verify the build on a physical iPhone and iPad, including local network permission, live cameras, foreground transfers, signed website links and offline launch. Confirm privacy and encryption declarations, screenshots, and the reason for allowing HTTP to user-selected servers before submitting for review.

## Try it

1. On the Dashboards tab, choose Try sample log to open Elimination 2. The Dashboards tab lists sources, shared and local dashboards, then entries. Switching tabs preserves them and the playback cursor. The app bundles the full demo match.
2. Search for EstimatedPose, open the field, scrub to a pose, and switch to 3D. Swipe back and open a numeric entry at the same time.
3. Choose Open log to copy a WPILOG, WPILOGXZ, or HOOT file from Files. Expand folders under Entries or search by abbreviated path or struct type. Scrub the timeline below the entries. A dash means no sample is available at the cursor. Select an entry to see its suggested widget. Swipe left on an imported file to delete the local copy.
4. Tap + on Dashboards to create a dashboard or folder, even without a log. Choose a widget in the empty pane, or open an entry from the browser and bookmark its preview. Open Edit entries to change the selection or switch to a compatible widget.
5. Use the dashboard menu to rename, lock, duplicate, move or close it. In Edit dashboard, open the menu beside a pane to split it or change its widget. Drag to reorder, then undo the change. In a window at least 800 points wide and 480 points tall, the dashboard opens beside a collapsible sidebar and shows all panes together. In smaller windows, swipe a widget header or drag across the pane icons at the bottom to switch panes. Tap the corner preview to jump to a pane. Pinch a graph or choose a time window in its settings. Long-press the graph header and choose Reset view to restore the original time range and vertical axes.
6. Long-press an entry for details, copy actions, or to add it to a new or existing widget. Swipe right to pin or left to hide. Search includes hidden entries.
7. Open another log to compare both logs. The first visible source sets the time base. Tap a source to hide or show it, use Edit to reorder sources, or use the menu to isolate, share or close a log. Closing a log keeps its local copy. Missing entries stay in the dashboard and can be removed in the editor. Long-press a dashboard for its actions.
8. In Logs, choose Connect to robot and enter a team number or IPv4 address. Join the same network as the robot and allow local network access.
9. Scrub back while connected or tap Live to pause. Go live follows new samples again. Use the live source menu to disconnect, reconnect, or save a WPILOG copy to Logs. Closing a session deletes its recording after confirmation and leaves saved copies intact.
10. In Settings, open DogLog Cloud. Sign in using the system sheet and join a team or paste an invite. For encrypted teams, use Add a device on an authorized device and paste its link here.
11. Open Logs → Team logs to download a file from SFTP or S3-compatible team storage, including local servers. A download becomes a local copy and remains after sign-out. Open Dashboards to see the team library. Share with team publishes the dashboard or folder and its contents. Duplicate makes a private copy. Stop sharing removes the shared item for everyone and keeps a private copy. The release app opens shared dashboard links once the team library has synced. When signed out and connected to an identified robot, Share on robot makes the item available to everyone on that robot.
12. In Logs, choose Start downloading. Enter the same team number or IP address used for live data. Studio checks both internal and USB storage while the app is open. Pause a transfer, then resume it to copy only the remaining bytes. Open a downloaded run or choose Show in Files to see DogLog/Logs. In Download settings, filter by age or official matches. A storage limit permanently deletes older synced logs on the device to make room.
13. In Logs, choose Open from URL and paste a direct HTTP or HTTPS log address. To test a link, open `doglog://open?url=<percent-encoded-log-url>`. Release builds also handle Studio website links. A run opens its default logs, a file opens only that log, and a folder lists the team's logs under that path. Old dashboard snapshot links show an unsupported link error.
14. With writable team storage, check Team uploads in Logs. A completed log uploads after a newer run starts. Try pausing uploads while downloads continue.
15. Connect to a live robot advertising an MJPEG feed, add a Camera widget, and choose its feed. Pause playback and return to Live to verify the stream restarts.

## Boundary

SwiftUI owns navigation, file selection, the local dashboard library, entry selection, playback controls, and preferences. One WKWebView hosts the bundled renderer for the session. Each import gets a temporary local URL. The worker parses each log once and keeps hidden logs in memory until they close. Swift receives entry names, searchable types and suggested widget types. Visible rows request formatted values in batches at the playback cursor. Swift sends the full split layout in wide windows or the active widget in compact windows and saves settings by entry path, including colors, visibility, roles and field connections. Studio keeps the samples and playback clock, sends timeline markers when the log opens, and reports playback position up to eight times per second during normal playback.

Notepad uses a native text editor. Visualizations use the bundled renderer. On a graph, drag to scrub, pinch to zoom, and tap to pin or dismiss the tooltip. The renderer draws the cursor and reads the samples directly. Native playback controls share its timeline and time window.

The library uses Studio's dashboard documents, including the split tree, notes, computed entries and widget configurations. Previous native dashboard lists are imported once per saved ID. The app runs without a dev server or a Tauri runtime.

Swift owns the NT4 WebSockets and delivers ordered batches to the page. The existing TypeScript client handles clock sync, subscriptions, decoding, reconnection and sample storage. The renderer bypasses the shared worker because only the page has the native transport. The recording worker writes WPILOG data in WebKit storage. On launch, Studio restores the session and reconnects unless the user disconnected. The live source stays above imported logs and sets the time base while visible.

A separate bundled page starts with the app and owns the dashboard library, account UI, session, encryption and team sync. Sign-in uses the system sheet and the same website and Cloud deployment as desktop releases, including in Studio Dev. The native lists require verified team access for shared items. The viewer receives computed entries with the layout. It sends widget changes back to the library, which checks the previous configuration before applying them to the original pane.
