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

Install [xcslot](https://github.com/ertembiyik/xcslot) with `brew install ertembiyik/tap/xcslot` for command-line builds and tests. These commands reuse two build slots across worktrees. Run `pnpm ios:build` to generate the project and build for the simulator. After generation, run tests with `pnpm ios:test -destination 'platform=iOS Simulator,name=iPhone 18 Pro'`, substituting an installed simulator.

## Nightly TestFlight builds

Xcode Cloud runs simulator tests and archives the app from `main` nightly or on demand. After a successful scheduled run, the Studio TestFlight Alpha workflow submits the build for TestFlight beta review and enables notifications for Alpha testers. It skips manual Xcode Cloud runs and pull requests.

To retry after a processing delay, run Studio TestFlight Alpha on `main` in GitHub Actions. It checks the latest scheduled run of the Internal TestFlight workflow. The App Store Connect key in `APPLE_API_KEY`, `APPLE_API_ISSUER` and `APPLE_API_KEY_P8` needs access to Xcode Cloud runs and TestFlight distribution.

## Release candidates

Include these instructions for reviewers in App Store Connect. Provide access to Cloud separately.

> [Open a match in Studio](https://doglog.studio/open?url=https%3A%2F%2Fdoglog.dev%2Fdemo%2FFRC_20251109_211045__E2.wpilogxz) to try log analysis without a robot or account. If the link opens in a browser, open Logs in Studio, tap the arrow next to Open log and choose Open from URL. Paste `https://doglog.dev/demo/FRC_20251109_211045__E2.wpilogxz` and tap Open. Tap Browse entries to explore signals and scrub through the match.

The manual release candidate workflow in Xcode Cloud produces a build eligible for external testing and App Store review. It doesn't submit to review or select testers. Verify the build on a physical iPhone and iPad, including local network permission, live cameras, foreground transfers, signed website links and offline launch. Confirm privacy and encryption declarations, screenshots, and the reason for allowing HTTP to user-selected servers before submitting for review.

## Try it

1. In the dashboard list, tap Open log and select a log from Files that contains EstimatedPose and a numeric entry. On iPhone, tap Back to return to the dashboard list and reveal the tab bar. Visit Logs, Cloud, and Settings, then return to Dashboards. Reopen the selected dashboard if the list is showing. Check that the log and playback position stay the same.
2. On the dashboard, tap Browse entries (the magnifying glass). Search for EstimatedPose, tap the entry, then tap Done. Scrub to a pose and switch to 3D. Reopen Browse entries and choose a numeric entry at the same time.
3. Choose Open log to open a WPILOG, WPILOGXZ, or HOOT file in place from Files. Expand folders under Entries or search by abbreviated path or struct type. Scrub the timeline below the entries. A dash means no sample is available at the cursor. Tap an entry twice to add it to the target widget and remove it again. Close the log and reopen it from Recently opened.
4. Tap + in the sidebar to create a dashboard or folder, even without a log. Tap an entry to fill an empty pane. Add a second compatible entry without dismissing the browser. Tap Done and verify that both entries appear.
5. Use the dashboard menu to rename, lock, duplicate, move or close it. Use + beside the pane icons to add a pane. Close it from the dashboard menu, then undo the change. In a window at least 800 points wide and 480 points tall, the dashboard shows all panes together. In smaller windows, swipe the dashboard title or drag across the pane icons at the bottom to switch panes. Tap the corner preview to jump to a pane. Pinch to zoom a graph. Open Widget options in the toolbar to change how angles wrap. Long-press the graph and choose Reset view to restore the original time range and vertical axes.
6. Check that long-press and the entry menu offer the same copy and widget actions. Swipe right to pin or left to hide. Search includes hidden entries.
7. Open two or more logs together from Files to compare them. The first visible source sets the time base. Choose Time offset from another log's menu to shift it, then clear the offset to line it up automatically again. Tap a source to hide or show it, use Edit to reorder sources, or use the menu to isolate, share or close a log. Closing a log leaves the original untouched. Check that missing entries stay in the dashboard. Long-press a dashboard for its actions.
8. In Dashboards, close any open logs, tap Connect to robot and enter a team number or IPv4 address. Join the same network as the robot and allow local network access.
9. Tap the current time and type one to go to. Scrub back while connected or tap Live to pause. Go live follows new samples again. Use the live source menu to disconnect, reconnect, or save a WPILOG copy to Logs. Closing a session deletes its recording after confirmation and leaves saved copies intact.
10. Select the Cloud tab and sign in using the system sheet. In a release build, open a team invite from Messages and check that Studio asks you to join. For an encrypted team, choose Add a device on a device that has the key and scan the QR code with your phone. Check that Cloud opens and the team's dashboards sync.
11. Open Logs → Team logs to download a file from SFTP or S3-compatible team storage, including local servers. Check that opening a remote log is temporary and an explicit download remains after sign-out. Look under Shared in the sidebar for team dashboards. Share with team publishes the dashboard or folder and its contents. Duplicate makes a private copy. Stop sharing removes the shared item for everyone and keeps a private copy. The release app opens shared dashboard links once the team library has synced. When signed out and connected to an identified robot, Share on robot makes the item available to everyone on that robot.
12. In Logs, choose Download logs from robot. Select a run, then try selecting individual files. Switch apps during a download and verify progress on return. Interrupt the transfer and resume it. Find the completed files in Files.
13. In Logs, tap the arrow next to Open log, choose Open from URL and paste a direct HTTP or HTTPS log address. To test a link, open `doglog://open?url=<percent-encoded-log-url>`. Release builds also handle Studio website links. A run opens its default logs, a file opens only that log, and a folder lists the team's logs under that path. Old dashboard snapshot links show an unsupported link error.
14. With writable team storage, upload a selected file, then try Upload to team from an open local source. Check that other files stay on the device.
15. Connect to a live robot advertising an MJPEG feed, add a Camera widget, and choose its feed. Pause playback and return to Live to verify the stream restarts.

## Boundary

SwiftUI owns navigation, file selection, the local dashboard library, entry selection, playback controls, and preferences. One WKWebView hosts the bundled renderer for the session. Each import gets a temporary local URL. The worker parses each log once and keeps hidden logs in memory until they close. Swift receives entry names, searchable types and suggested widget types. Visible rows request formatted values in batches at the playback cursor. Swift sends the full split layout in wide windows or the active widget in compact windows and saves settings by entry path, including colors, visibility, roles and field connections. Studio keeps the samples and playback clock, sends timeline markers when the log opens, and reports playback position up to eight times per second during normal playback.

Notepad uses a native text editor. Visualizations use the bundled renderer. On a graph, drag to scrub, pinch to zoom, and tap to pin or dismiss the tooltip. The renderer draws the cursor and reads the samples directly. Native playback controls share its timeline and time window.

The library uses Studio's dashboard documents, including the split tree, notes, computed entries and widget configurations. The app runs without a dev server or a Tauri runtime.

Swift owns the NT4 WebSockets and delivers ordered batches to the page. The existing TypeScript client handles clock sync, subscriptions, decoding, reconnection and sample storage. The renderer bypasses the shared worker because only the page has the native transport. The recording worker writes WPILOG data in WebKit storage. On launch, Studio restores the session and reconnects unless the user disconnected. The live source stays above imported logs and sets the time base while visible.

A separate bundled page starts with the app and owns the dashboard library, account UI, session, encryption and team sync. Sign-in uses the system sheet and the same website and Cloud deployment as desktop releases, including in Studio Dev. The native lists require verified team access for shared items. The viewer receives computed entries with the layout. It sends widget changes back to the library, which checks the previous configuration before applying them to the original pane.
