# platforms Specification

## Purpose

Define how Studio is distributed and supported: as an installable, offline-capable website, as a native Android app, as an iOS app for iPhone and iPad, and as a desktop app for Windows, macOS, and Linux. The Android, iOS, and desktop apps remove browser networking limits.

## Requirements

### Requirement: Supported browsers and operating systems

The web app SHALL support browsers that have every Baseline Widely Available feature, and MAY use newer features only when Studio still works without them. The desktop app SHALL support macOS 15 Sequoia, Windows 10, Ubuntu 22.04, and later versions of each.

#### Scenario: Older supported browser

- **GIVEN** a browser that supports Baseline Widely Available features but nothing newer
- **WHEN** the user opens a log in the web app
- **THEN** the log is viewable and Studio works the same as in the newest browsers

#### Scenario: Unsupported macOS version

- **WHEN** a user on macOS 14 tries to open the desktop app
- **THEN** macOS says the app needs a newer version of macOS

### Requirement: Web app

Studio SHALL be available as a website that supports opening logs in modern browsers and live connections where the browser allows them.

#### Scenario: Open a log in the browser

- **WHEN** a user visits the Studio website and opens a `.wpilog` file
- **THEN** the log is viewable without installing anything

#### Scenario: Live connection in Chrome

- **GIVEN** a user on Chrome visits the Studio website
- **WHEN** they connect to a robot by IP address and grant the local network permission
- **THEN** the live connection works

#### Scenario: Phone with a notch and home indicator

- **GIVEN** a user opens Studio on an iPhone with a Dynamic Island and a home indicator, in the browser or as an installed web app
- **WHEN** they open the sidebar, in portrait or landscape
- **THEN** its header, pages, dashboards, and bottom rows stay inside the screen's safe area, clear of the Dynamic Island and home indicator
- **AND** the timeline's controls stay above the home indicator, while dashboard panes reach behind it
- **AND** the app's backgrounds still reach the screen's edges
- **AND** pages and panes fill the screen below the top bar instead of floating as cards on the frame, with their backgrounds reaching the screen's sides in landscape

#### Scenario: Scroll a page to the bottom on a phone

- **GIVEN** Studio is using the phone layout and the phone reports a bottom safe-area inset
- **WHEN** the user scrolls to the bottom of a page such as Cloud or Settings
- **THEN** the last item keeps its usual bottom gap above the safe area
- **AND** the page background reaches the bottom of the screen

#### Scenario: Toast on a phone with a bottom safe area

- **GIVEN** the phone reports a bottom safe-area inset
- **WHEN** Studio shows a toast
- **THEN** the toast keeps its usual bottom gap above the safe area

### Requirement: Search results

The website's home page SHALL be listed in search results as "DogLog Studio: FRC robot log viewer" with a description of what Studio does, under the site name "DogLog Studio". Every other path MUST ask search engines not to index it, since it shows someone's own dashboards, logs, or links, without blocking crawlers that make link previews.

#### Scenario: Search for an FRC log viewer

- **WHEN** a search engine crawls `https://doglog.studio/`
- **THEN** it finds the title "DogLog Studio: FRC robot log viewer", Studio's description, and the site name "DogLog Studio"
- **AND** the page's canonical address is `https://doglog.studio/`, with or without query parameters

#### Scenario: Crawl a dashboard link

- **WHEN** a search engine crawls a dashboard, log, or shared link
- **THEN** the response asks it not to index the page
- **AND** `robots.txt` still allows the path, so chat apps can show its link preview

### Requirement: Offline web app

The web app SHALL be an installable PWA that works offline after the first visit, including opening logs.

#### Scenario: No internet at an event

- **GIVEN** the user visited Studio before
- **WHEN** they open it with no internet connection
- **THEN** Studio loads and can open logs
- **AND** field widgets draw the current season's field, and past seasons' fields they showed in the last 30 days

#### Scenario: New version deployed while Studio is open

- **GIVEN** the user has Studio open in a browser tab
- **WHEN** a new version of the website is deployed
- **THEN** the open tab keeps working on its current version without errors or reloads
- **AND** Studio opens on the new version once every Studio tab and window has been closed

### Requirement: Android app

The Android app SHALL provide native navigation, log selection, entry browsing, playback, dashboard controls, and preferences. It SHALL bundle the mobile renderer and dashboard library. It MUST use native connections for robot data and file transfers.

#### Scenario: First launch without internet access

- **WHEN** the user opens Studio on a phone without internet access and opens a log stored on the phone
- **THEN** they can browse entries, scrub playback, and save a widget to a local dashboard
- **AND** the dashboard remains available after relaunch

#### Scenario: Import a file

- **WHEN** the user selects a supported log or opens it from another app
- **THEN** Studio opens it in place alongside other sources
- **AND** closing a source leaves the original untouched

#### Scenario: Debug a robot on Wi-Fi without internet access

- **GIVEN** the user joins the robot's Wi-Fi while cellular data is still enabled
- **WHEN** they connect by team number or IP
- **THEN** Studio shows changing robot values
- **AND** live updates resume after the phone disconnects and rejoins the robot's Wi-Fi

### Requirement: iOS app

Studio SHALL be available as an iOS app for iPhone and iPad on iOS 18 and later. The app MUST bundle its log reader and widget renderer so it works offline from its first launch, and MUST update through the App Store or TestFlight rather than from the website. It SHALL use the phone layout and wider layouts at the same sizes as the web app.

#### Scenario: First launch without internet

- **GIVEN** a user installed the iOS app and has no internet connection
- **WHEN** they open it and open a log from Files
- **THEN** Studio shows the log

### Requirement: App features in the iOS app

Where another spec says a feature needs the desktop app because a browser can't do it, ex. live connections without browser restrictions, camera feeds, opening logs from any URL, manual downloads from the robot, and SFTP storage or storage at a local network or `http://` address, the iOS app SHALL support it too.

#### Scenario: Live connection on an iPhone

- **GIVEN** a user opens the iOS app for the first time
- **WHEN** they connect to a robot by team number
- **THEN** iOS asks to let Studio find devices on the local network
- **AND** once they allow it, the live connection works without a browser restriction

#### Scenario: Review a live recording on iOS

- **GIVEN** a live session is receiving samples
- **WHEN** the user scrubs back in a widget
- **THEN** the cursor stays at the selected time as the recording grows
- **AND** Go live returns to the newest sample

#### Scenario: Keep a live recording in Logs

- **GIVEN** a connected or disconnected session with recorded samples
- **WHEN** the user chooses Save as WPILOG from the source menu
- **THEN** a copy appears in Logs on the device
- **AND** closing the session leaves that copy available to open and share

### Requirement: Computer features left out of the iOS app

The iOS app MUST NOT offer what only makes sense on a computer: multiple windows, moving sources between windows, the menu bar, updating from within Studio or choosing a release channel, the `doglog` command and connecting agents, page zoom, exporting dashboard images and videos, and reading whole folders, ex. robot projects. It MUST NOT offer to download the desktop app or install the web app.

#### Scenario: Settings in the iOS app

- **WHEN** a user opens Settings in the iOS app
- **THEN** it offers no release channel, `doglog` command, or agent setup

### Requirement: Open logs in the iOS app

The iOS app SHALL offer to open `.wpilog`, `.wpilogxz`, `.hoot`, and `.revlog` logs from Files and other apps' share sheets. Opening one MUST add it as another source, like opening a log from the source list.

#### Scenario: Open a log from Files

- **GIVEN** `qual13.wpilog` is in iCloud Drive
- **WHEN** the user taps it in Files and chooses DogLog Studio
- **THEN** Studio opens and adds `qual13.wpilog` to its sources

### Requirement: Links open the iOS app

Links to Studio's website that the desktop app handles, ex. shared dashboards, logs, runs, `/cloud`, `/open`, and `/import` links, SHALL open in the iOS app when it's installed, along with `doglog://` links. Other pages of the website MUST stay in the browser.

#### Scenario: Open a shared dashboard link on an iPhone

- **GIVEN** the iOS app is installed
- **WHEN** the user taps a `https://doglog.studio/shared/<id>` link in Messages
- **THEN** the iOS app opens and shows that shared dashboard

#### Scenario: Open the home page

- **GIVEN** the iOS app is installed
- **WHEN** the user taps a `https://doglog.studio/` link
- **THEN** Safari opens the website

### Requirement: Save files on iOS

Where the desktop app saves a file with a save dialog or the web app downloads one, ex. exporting a live session, the iOS app SHALL show the share sheet, so the user can save the file to Files or send it to another app.

#### Scenario: Export a live session on an iPhone

- **GIVEN** a live session is recording
- **WHEN** the user exports it
- **THEN** the share sheet opens with the exported log, offering Save to Files

### Requirement: Install screenshots

The web app's manifest SHALL include screenshots of Studio in its phone layout and on wider screens, so browsers that show screenshots when installing a web app can preview it. Studio MUST NOT download them for offline use.

#### Scenario: Install on a phone

- **GIVEN** a browser that shows screenshots when installing a web app
- **WHEN** a user on a phone installs Studio
- **THEN** the browser shows screenshots of Studio's phone layout

### Requirement: Desktop app

Studio SHALL be available as a desktop app for Windows, macOS, and Linux with every feature of the web app, live connections without browser restrictions, and log sync from the robot.

#### Scenario: Live connection on desktop

- **WHEN** a user on the desktop app connects to a robot by team number
- **THEN** the connection works without any permission prompt or browser restriction

### Requirement: Open logs from the OS

The desktop app SHALL register itself as an app for `.wpilog`, `.wpilogxz`, `.hoot`, and `.revlog` files, so opening one from the OS opens it in Studio. The installed web app SHALL do the same in browsers that support file handling, ex. Chrome and Edge. The Android app SHALL offer to open logs from other apps, which Android matches by MIME type, so it MUST accept `application/octet-stream`.

#### Scenario: Log icons in Finder

- **GIVEN** Studio is installed on macOS
- **WHEN** Finder displays a log using Studio's file association instead of a thumbnail or another app's icon
- **THEN** macOS draws the document icon with a WPILib badge for `.wpilog` and `.wpilogxz`, a CTRE badge for `.hoot`, or a REV badge for `.revlog`

#### Scenario: Double-click a log

- **GIVEN** the desktop app is installed
- **WHEN** the user double-clicks a `.wpilog` file
- **THEN** Studio opens and shows that log

#### Scenario: Studio is already open

- **GIVEN** the desktop app is open
- **WHEN** the user opens a `.wpilog` file from the OS
- **THEN** Studio shows that log

#### Scenario: Open a log with the installed web app

- **GIVEN** the user installed the web app in Chrome
- **WHEN** the user opens a `.wpilog` file with DogLog Studio from the OS
- **THEN** Studio opens and shows that log

### Requirement: Open extension packages from the OS

Studio SHALL register for `.doglogx` files on desktop and in installed web apps that support file handling. Studio SHALL use the Studio logo as the document badge in Finder.

#### Scenario: Open an extension package

- **WHEN** the user opens a local `.doglogx` file with Studio
- **THEN** Studio validates the package and asks the user to confirm installation or replacement
- **AND** canceling leaves installed extensions unchanged
- **AND** the package never appears in recent logs

### Requirement: Open log links in the desktop app

The desktop app SHALL register itself as the handler for `doglog://open?url=<log-url>` URLs, downloading and opening the log natively without browser CORS limits. On cold start, the link MUST open in the initial window. When Studio is already running, it MUST reuse the last-focused window if that window has neither a log nor a live session; otherwise it MUST open a new window.

#### Scenario: Open a log link with Studio already showing another log

- **GIVEN** the desktop app is open and showing `qual12.wpilog`
- **WHEN** the user opens `doglog://open?url=https://example.com/qual13.wpilog`
- **THEN** a new Studio window opens and loads `qual13.wpilog`
- **AND** the existing window keeps showing `qual12.wpilog`

#### Scenario: Open a log link when the focused window is empty

- **GIVEN** the desktop app is open and the focused window has no log and no live session
- **WHEN** the user opens `doglog://open?url=https://example.com/qual13.wpilog`
- **THEN** that window loads `qual13.wpilog` without opening another window

### Requirement: Open log links in the web app

The web app SHALL handle `/open?url=<log-url>` with desktop handoff. Desktop Chromium opens `doglog://open?url=<log-url>` while fetching, aborting if focus leaves right after and restarting if focus returns on `/open`. Desktop Safari and Firefox show an "Open in the desktop app?" toast that aborts the fetch on Open. Mobile fetches directly. Valid logs redirect replacing history; failures stay on `/open` with Open in desktop app, Download file, and Back to dashboards.

#### Scenario: Open a log link in a browser when CORS blocks the host

- **GIVEN** `https://example.com/qual13.wpilog` does not send CORS headers
- **WHEN** a user opens `https://doglog.studio/open?url=https://example.com/qual13.wpilog` in a desktop browser without opening the desktop app
- **THEN** Studio stays on `/open`, explains that the browser could not fetch the file, and offers Open in desktop app, Download file, and Back to dashboards

#### Scenario: Open a log link in desktop Safari and choose Open in the toast

- **GIVEN** a user opens `https://doglog.studio/open?url=https://example.com/qual13.wpilog` in desktop Safari
- **WHEN** they choose Open in the "Open in the desktop app?" toast while the log is downloading
- **THEN** Studio aborts the browser download and opens `doglog://open?url=https%3A%2F%2Fexample.com%2Fqual13.wpilog`

### Requirement: Open recent logs

The desktop app SHALL keep a list of the 10 logs it opened most recently, newest first. The source list's header menu's Open recent submenu and, on macOS, File > Open Recent MUST list them, with an item that clears the list. Logs opened from a path, ex. with the file picker, by dropping them on the window, from the OS, or from the Logs page, MUST be added, and logs that can't be read MUST be removed.

#### Scenario: Reopen a recent log

- **GIVEN** the user opened `match.wpilog` in the desktop app on macOS
- **WHEN** the user chooses File > Open Recent > match.wpilog
- **THEN** that log is added to the focused window

#### Scenario: Reopen a recent log from the source list

- **GIVEN** the user opened `match.wpilog` in the desktop app
- **WHEN** the user chooses Open recent > match.wpilog in the source list's header menu
- **THEN** that log is added to the window

#### Scenario: Recent log was deleted

- **GIVEN** `match.wpilog` is in the recent logs
- **AND** the file was deleted
- **WHEN** the user chooses it
- **THEN** Studio shows that it couldn't open the log
- **AND** it's removed from the recent logs

### Requirement: Recent logs in the Dock and jump list

The desktop app SHALL add the logs it opens to the OS's recent documents, which macOS lists in the Dock icon's menu and Windows in the taskbar icon's jump list. Clearing the recent logs MUST clear them there too. The OS sorts that list. Linux and the installed web app have no equivalent, since web app manifest shortcuts are fixed when it's installed.

#### Scenario: Reopen a recent log from the Dock

- **GIVEN** the user opened `match.wpilog` in the desktop app on macOS
- **WHEN** the user chooses match.wpilog in the Dock icon's menu
- **THEN** Studio shows that log

### Requirement: Open recent logs in the web app

In browsers that support the File System Access API, the web app SHALL list recent logs opened through the file picker, drag and drop, or the OS. Other browsers MUST omit the list. When reopening a log, Studio MUST ask for read access if needed. If the browser doesn't grant access, Studio MUST keep the log in the list and offer the file picker immediately.

#### Scenario: Reopen a recent log in the web app

- **GIVEN** the user opened `match.wpilog` in the web app in Chrome, then reloaded the page
- **WHEN** the user chooses Open recent > match.wpilog in the source list's header menu
- **AND** allows Studio to view the file
- **THEN** that log is added to the window

#### Scenario: Decline access to a recent log

- **GIVEN** `match.wpilog` is in the web app's recent logs
- **WHEN** the user chooses it and doesn't allow Studio to view the file
- **THEN** no source is added
- **AND** `match.wpilog` stays in the recent logs
- **AND** Studio offers a Choose file button to open it manually

#### Scenario: Choose a declined recent log again

- **GIVEN** the user didn't allow Studio to view `match.wpilog` from the recent logs
- **WHEN** the user chooses it again
- **THEN** Studio shows an error that it isn't allowed to read `match.wpilog`
- **AND** the error has a Choose file button that opens the file picker

### Requirement: Open logs from a terminal

The desktop app SHALL provide a `doglog` terminal command that opens Studio in a new window, showing the log at the file path or HTTP(S) URL it's given. The same command also controls open windows and runs the MCP server for agents, see agent-control. Installing the desktop app SHALL add the command to the PATH where the installer allows it, and macOS SHALL have a button in settings to install it.

#### Scenario: Open a log from a terminal

- **GIVEN** the `doglog` command is installed
- **WHEN** the user runs `doglog match.wpilog`
- **THEN** a new Studio window opens and shows that log
- **AND** the terminal is free to use while Studio is open

#### Scenario: Open a log URL from a terminal

- **GIVEN** the `doglog` command is installed
- **WHEN** the user runs `doglog https://example.com/match.wpilog`
- **THEN** a new Studio window opens and downloads and shows that log

#### Scenario: Studio is already open

- **GIVEN** a Studio window is open
- **WHEN** the user runs `doglog match.wpilog`
- **THEN** a separate window shows that log, so the open window's sources don't change

#### Scenario: Help

- **WHEN** the user runs `doglog --help` on macOS or Linux
- **THEN** the terminal shows how to use the command

#### Scenario: Install on macOS

- **GIVEN** the desktop app is installed on macOS
- **WHEN** the user clicks the button in settings to install the command and enters their password
- **THEN** `doglog` works in new terminals

### Requirement: Move sources between windows

The desktop app SHALL let users move a source to another window, from the source's Move to submenu, which lists New window and every other open window by title, or by dragging its row onto another window's source list. A moved source MUST appear in the other window right away, with its data, without reading or downloading the log again. Moving a window's last source MUST leave the window open without sources.

#### Scenario: Move it back

- **GIVEN** the user popped `qual13.wpilog` out into a new window
- **WHEN** the user drags its row onto the first window's source list, the same as moving any source
- **THEN** `qual13.wpilog` is added to the first window where it was dropped in the list, without reading the file again
- **AND** the new window stays open without sources

### Requirement: Window for a moved source

A new window opened by moving a source SHALL show the dashboard the source's old window showed, with the cursor at the same moment of that source, paused or following live as it was.

#### Scenario: Pop out a log

- **GIVEN** a window shows the Drivetrain dashboard with `qual12.wpilog` and `qual13.wpilog`, paused at the start of auto
- **WHEN** the user chooses Move to > New window from `qual13.wpilog`'s menu
- **THEN** a new window opens showing the Drivetrain dashboard with `qual13.wpilog`, paused at the start of its auto
- **AND** the first window keeps showing `qual12.wpilog`

### Requirement: Drag a source out of a window

In the desktop app, dropping a source's row outside every Studio window SHALL open a new window at the drop point with that source, like dragging a browser tab out, the same as choosing Move to > New window.

#### Scenario: Drag a log out

- **GIVEN** a window has `qual12.wpilog` and `qual13.wpilog`
- **WHEN** the user drags `qual13.wpilog`'s row onto the desktop
- **THEN** a new window opens there with `qual13.wpilog`
- **AND** the first window keeps `qual12.wpilog`

### Requirement: Move the live session between windows

Moving the live session to another window MUST keep it connected and keep its history, disconnect gaps, and recording, which the other window now owns. A window that already has a live session MUST NOT accept another, so Move to omits it for the live session and a dropped live session snaps back.

#### Scenario: Pop out the live session

- **GIVEN** the user is connected to the robot with `reference.wpilog` open, and the cursor follows the live session
- **WHEN** the user drags the live session's row outside every Studio window
- **THEN** a new window opens where it was dropped, following the live session with all of its history
- **AND** the robot stays connected without a gap on the timeline
- **AND** the first window keeps `reference.wpilog`

#### Scenario: Window with its own live session

- **GIVEN** two windows are each connected to the robot
- **WHEN** the user opens the Move to submenu of one window's live session
- **THEN** it lists New window but not the other window

#### Scenario: Restore a moved live session

- **GIVEN** the user moved the live session to a new window, then quit Studio
- **WHEN** the user opens Studio again
- **THEN** the live session is restored like any other (see the data-sources spec's restore the live session)

### Requirement: Desktop installers in the web app

Desktop app download links in the web app SHALL serve installers from the latest published Stable release.

#### Scenario: Install from the web app

- **WHEN** the user follows a desktop download link in the web app
- **THEN** the link serves the latest Stable installer for that platform without requiring a web app release
- **AND** a fresh install checks Stable for updates by default

### Requirement: Release notifications

After publishing a desktop manifest or deploying the web app, the deploy job SHALL record the latest desktop version or web commit in one document per channel (Stable, Nightly, Dev, or Web). Desktop and web clients SHALL subscribe to their channel even when signed out. They MUST respond to the current release when they connect and to subsequent releases without polling. Users MAY still check for updates manually.

#### Scenario: Release while Studio is open

- **GIVEN** Studio is open and signed out
- **WHEN** a new release becomes available on its channel
- **THEN** Studio starts downloading the update in the background
- **AND** releases on other channels have no effect

### Requirement: Desktop auto-update

Studio SHALL follow the channel in Settings, defaulting to the installed channel. It MAY downgrade only when switching channels. Studio SHALL download updates in the background and install them on normal quit without reopening Studio. It MUST NOT restart unless the user chooses to relaunch. Only a manual check or an update required for Cloud sync MAY show an update toast.

#### Scenario: New version available

- **GIVEN** a newer desktop version is available on the selected channel
- **WHEN** Studio learns about the release
- **THEN** Studio downloads it once across all open windows without a toast
- **AND** the sidebar offers Relaunch to update when the download finishes
- **AND** if the download fails, the user can retry it from the sidebar

#### Scenario: Install on quit

- **GIVEN** Studio has finished downloading an update for the selected channel
- **WHEN** the user quits Studio, even offline
- **THEN** Studio installs the update without relaunching
- **AND** closing one window while another stays open does not install it
- **AND** quitting during a download does not wait for it or install a partial package

#### Scenario: Recover a downloaded update

- **GIVEN** Studio closed before installing a downloaded update
- **WHEN** the user opens Studio again, even offline
- **THEN** the sidebar offers to relaunch without another download or toast

#### Scenario: New version on another channel

- **GIVEN** the user installed a Nightly build and a newer Dev build is released, with no newer Nightly build
- **WHEN** the user checks for updates
- **THEN** Studio does not offer the Dev build

#### Scenario: Switch to a channel with a lower version number

- **GIVEN** the user installed Studio 2026.0.0 from Stable
- **WHEN** they select Dev, whose latest build is 2026.0.0-dev.24
- **THEN** Studio downloads 2026.0.0-dev.24 and waits for quit or relaunch to install it
- **AND** if the user switches back to Stable first, Studio discards the Dev update

#### Scenario: Check for updates from the menu

- **GIVEN** the desktop app is running on macOS
- **WHEN** the user chooses DogLog Studio > Check for Updates…
- **THEN** a toast says Studio is up to date or shows the download progress

#### Scenario: Check after a background download

- **GIVEN** a desktop update is ready
- **WHEN** the user chooses Check for updates in the command palette or Update in the Cloud warning
- **THEN** Studio offers to relaunch and waits for the user to choose Relaunch

#### Scenario: Update with the keyboard

- **GIVEN** the desktop app is running
- **WHEN** the user presses ⇧⌘U to check for updates
- **THEN** a toast shows Studio checking for updates, then shows download progress if an update is available
- **AND** pressing ⇧⌘U after the download finishes relaunches Studio into the update

#### Scenario: Update from the toast

- **GIVEN** a manual check found and downloaded an update
- **THEN** the toast has a Relaunch button that relaunches Studio into the update
- **AND** hovering the button shows a tooltip with the shortcut

#### Scenario: Update progress

- **WHEN** the desktop app downloads an update from About, the shortcut, or the menu
- **THEN** the toast shows the download's percent as it counts up, in the same toast
- **AND** once the download finishes, the same toast says Update ready and stays until the user relaunches or dismisses it

#### Scenario: Check for updates repeatedly

- **WHEN** the user checks for updates several times in a row, from any mix of the shortcut, menu, and About dialog
- **THEN** at most one update toast is shown, and each check replaces it in place
- **AND** downloading the update, restarting into it, or failing to, replaces that same toast

#### Scenario: No internet at an event

- **WHEN** the user opens the desktop app with no internet connection
- **THEN** Studio opens normally without showing an update error

### Requirement: Web app updates

The web app SHALL download newer deployed versions in the background and offer to reload into them once they finish downloading. New versions deploy often, so it MUST NOT show a toast about one unless the user checked for updates or can't keep using Cloud without updating. It MUST NOT switch to the new version on its own while Studio is open, and since the web app can't know the new version's number, it MUST NOT show one.

#### Scenario: New version deployed

- **GIVEN** a newer version of the web app is deployed
- **WHEN** the user opens Studio in a browser with internet access
- **THEN** the new version downloads in the background without a toast or a button in the sidebar
- **AND** once it finishes, the bottom of the sidebar shows a Reload to update button, still without a toast
- **AND** clicking it reloads every open Studio tab into the new version

#### Scenario: Background download fails on the web

- **WHEN** the internet connection drops while a new version downloads in the background
- **THEN** Studio keeps working on its current version without showing an update or an error
- **AND** the new version downloads the next time the browser checks for one

#### Scenario: Update with the keyboard on the web

- **WHEN** the user presses ⌥⇧U in the web app before Studio offers an update
- **THEN** a toast shows Studio checking for updates, then says Studio is up to date or shows the new version downloading
- **AND** once a new version finishes downloading, the toast says Update ready and offers to reload
- **AND** pressing ⌥⇧U again reloads every open Studio tab into it

#### Scenario: Update progress on the web

- **WHEN** the user checks for updates from About, the shortcut, or the crash screen before the new version finishes downloading
- **THEN** the toast shows how much of the new version has downloaded as it counts up, in the same toast
- **AND** once the download finishes, the same toast says Update ready and offers to reload
- **AND** if the download fails, the toast says so, and checking for updates again retries it

#### Scenario: Open the web app offline

- **WHEN** the user opens the web app with no internet connection
- **THEN** Studio opens normally without showing an update error

### Requirement: Desktop window size and position

The desktop app SHALL open its window with the size, position, and maximized state of the last closed window. Only the first open window MUST go back to the saved position, other windows MUST open centered with the saved size so they don't cover it. Fullscreen MUST NOT be restored. A window MUST appear already in place with its page drawn, without animating to its size or showing an empty frame first.

#### Scenario: Reopen Studio

- **GIVEN** the user moved and resized the Studio window
- **WHEN** they close Studio and open it again
- **THEN** the window has the same size and position

#### Scenario: Open a second window

- **GIVEN** a Studio window is open
- **WHEN** the user opens another window
- **THEN** the new window has the saved size and is centered on the screen

#### Scenario: Screen was disconnected

- **GIVEN** Studio was closed on an external monitor
- **WHEN** the user opens Studio without that monitor connected
- **THEN** the window opens on a connected screen

### Requirement: Desktop minimum window size

The desktop window SHALL NOT be made smaller than 720 by 480 pixels. On a dashboard, it MUST also stay big enough for every pane to be at least 200 by 120 pixels beside the sidebar, entry browser, and timeline bar at their current sizes, and it MUST grow to fit when a split or a wider entry browser needs more room.

#### Scenario: Navigate while maximized

- **GIVEN** a maximized desktop window
- **WHEN** the user switches between pages with different minimum sizes
- **THEN** the window stays maximized
- **AND** restoring it applies the current page's minimum size

#### Scenario: Shrink the window

- **WHEN** the user drags the window's corner to make it as small as possible on the Settings page
- **THEN** it stops at 720 by 480 pixels

#### Scenario: Shrink a window with many panes

- **GIVEN** a dashboard with four panes side by side
- **WHEN** the user makes the window as narrow as possible
- **THEN** it stops once each pane is 200 pixels wide

#### Scenario: Split a pane in a small window

- **GIVEN** a window that's as narrow as the panes allow
- **WHEN** the user splits a pane right
- **THEN** the window widens so each pane is still 200 pixels wide

### Requirement: App icon

The desktop app icon, the installed web app icon, and the browser tab icon SHALL use the DogLog logo.
On macOS 26 and later, the desktop app SHALL provide a layered app icon that follows the system's icon and widget style.

#### Scenario: Desktop icon

- **WHEN** the user installs the desktop app
- **THEN** its icon is the DogLog logo

#### Scenario: Dark macOS icon

- **GIVEN** the user has installed the desktop app on macOS 26 or later
- **WHEN** macOS uses the Dark icon and widget style
- **THEN** the desktop app uses the dark variant of the layered DogLog icon, with a light red trace and cursor that stand out against the dark background

#### Scenario: Installed web app

- **WHEN** the user installs the web app
- **THEN** its icon is the DogLog logo

#### Scenario: Masked web app icon

- **WHEN** the platform masks the installed web app's icon in the launcher or splash screen
- **THEN** the background fills the mask without an inner outline, the trace's tail meets the left edge, and its bends and ring remain fully visible

### Requirement: About dialog

Studio SHALL offer About in Settings on every platform and in the macOS app menu. The dialog SHALL show the app logo, description, contributor list, and copyright. Its text SHALL be selectable. The build label SHALL show the running version or, for an unversioned build, the short commit hash when available. Outside the iOS and Android apps, it SHALL offer Check for updates next to the build label, or the update's next step when found: downloading it, then restarting into it.

#### Scenario: Open About from the macOS app menu

- **GIVEN** Studio version 2026.1.0 was built from commit `9867e24`
- **WHEN** the user chooses DogLog Studio > About DogLog Studio
- **THEN** the dialog opens over the current page and shows `v2026.1.0` without the commit hash

#### Scenario: Open About from Settings

- **WHEN** the user selects About DogLog Studio in Settings
- **THEN** the dialog opens with a bulleted list of acknowledgments

#### Scenario: Open About in an unversioned build

- **GIVEN** an unversioned build of Studio was built from commit `9867e24`
- **WHEN** the user opens About
- **THEN** the build label shows `9867e24` instead of the placeholder version

#### Scenario: Check for updates from About

- **WHEN** the user selects Check for updates in the About dialog
- **THEN** Studio checks for a newer version and reports the result without installing anything
- **AND** if an update is found, the same button shows the download in progress, then offers to restart
- **AND** in the web app, a found update downloads without another click, then the button offers to reload into it

#### Scenario: Open About in the native apps

- **WHEN** the user opens About in the iOS or Android app
- **THEN** it shows Studio's version without Check for updates

### Requirement: Error reports

Production builds SHALL report uncaught errors so they can be fixed. The production web app MAY also sample page-load and navigation timings. Reports MUST NOT include log contents, page URLs, referrers, outgoing requests, or personal info such as hostnames, and stored reports MUST NOT keep IP addresses.

The hosted web app SHALL send reports through a same-origin endpoint that does not forward visitor IP, referrer, or credential headers.

#### Scenario: Error while a log is open

- **GIVEN** a user has opened `qual13.wpilog` from `https://example.com/logs/qual13.wpilog` on the production web app
- **WHEN** an uncaught error occurs
- **THEN** an error report is sent without the log's URL, its entries, or their values

### Requirement: Web analytics

The hosted web app MAY count page views, recording each page's path, referrer, browser, operating system, device type, country, and load timings. Analytics MUST NOT use cookies or record query strings. The desktop app MUST NOT count page views.

#### Scenario: Open a log from a URL

- **GIVEN** a user opens `https://doglog.studio/?log=https://example.com/logs/qual13.wpilog`
- **WHEN** the page view is counted
- **THEN** analytics record the path `/` without the log's URL

### Requirement: Cloud analytics

Production Cloud SHALL record an analytics event when an account is created or deleted, a signed-in Studio refreshes its sign-in, team membership changes, an invite link is created, a dashboard is first shared with a team or a window stops viewing one, a team's storage is first connected or is disconnected, runs are added or deleted, videos are added, and an agent is disconnected or runs a Cloud command. Cloud MUST send events from its servers.

#### Scenario: Create a team

- **GIVEN** a signed-in user named Alex
- **WHEN** they create a team named Robodogs
- **THEN** Cloud records a team creation with their account ID and the team's ID
- **AND** the event includes neither Alex nor Robodogs

#### Scenario: Connect storage

- **GIVEN** a team without end-to-end encryption and a team with it
- **WHEN** an admin of each connects Cloudflare R2 storage
- **THEN** Cloud records that the first team connected R2 storage, without its bucket, address, or credentials
- **AND** records only that the second team connected encrypted storage, since Cloud can't read which kind

#### Scenario: Keep sharing a dashboard

- **GIVEN** a team member shared a dashboard with their team
- **WHEN** they keep editing it, or a teammate opens it
- **THEN** Cloud doesn't record another share

### Requirement: Cloud analytics contents

Cloud usage events MUST identify only the account ID, or the team ID when no account made the change, and whether it came from Studio, an agent, or the API. A dashboard view MUST record only how long it lasted, not which dashboard. A Cloud command MUST record only its name, how long it took, whether it failed, and the name of the agent's app, never its input or result.

#### Scenario: View a team dashboard

- **GIVEN** a team member opens a team dashboard named Auto tuning
- **WHEN** they close it 10 minutes later
- **THEN** Cloud records a 10 minute dashboard view with their account ID and the team's ID
- **AND** the event doesn't identify the dashboard

#### Scenario: An agent runs a Cloud command

- **GIVEN** an agent app named Claude connected to Alex's account
- **WHEN** it creates a team named Robodogs
- **THEN** Cloud records a `team_create` command from Claude, with how long it took and whether it failed
- **AND** the command's event includes nothing the agent sent or got back, such as Robodogs

### Requirement: Cloud analytics profiles

Account profiles MUST contain only the account ID and when it was last active. Team profiles MAY also contain the team name and the default team number set by an admin. Cloud MUST send these fields only through team profile updates.

#### Scenario: Update a team profile

- **WHEN** someone creates a team or an admin changes its default team number
- **THEN** Cloud updates the analytics profile keyed by the team ID with the current name and default number
- **AND** when an admin clears the default number, Cloud sends a null number

#### Scenario: Delete a team

- **WHEN** an admin deletes a team
- **THEN** Cloud sends null values for the name and number to clear them from the current analytics profile

### Requirement: Cloud identity in error reports

Frontend error reports and native panic reports SHALL include the opaque Cloud account ID once Studio knows the signed-in account and, for native reports, has resolved team membership. Reports SHALL also include the opaque team ID when known. Reports MUST NOT include Cloud display names or team names, or either ID while signed out.

#### Scenario: Errors before and after signing out of Cloud

- **GIVEN** a signed-in user belongs to a Cloud team and Studio has loaded their account and team
- **WHEN** Studio reports a frontend error or a native panic
- **THEN** the report includes the account and team IDs but neither name
- **AND** reports for errors or panics after sign-out include neither ID
