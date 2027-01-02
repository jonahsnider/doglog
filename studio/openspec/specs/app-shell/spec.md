# app-shell Specification

## Purpose

Define the overall layout of DogLog Studio: a vertical sidebar on the left for managing data sources, auxiliary pages, and dashboards, with the selected item shown in the main area.

## Requirements

### Requirement: Sidebar layout

The app SHALL show a vertical sidebar on the left containing, from top to bottom: the sidebar toggle, the source list, a pages section, the Shared section, and the Dashboards section. The source list MUST be set apart by spacing and a muted label. Like a browser's pinned tabs, a divider line MUST separate the shared dashboards from the Dashboards section. The Shared heading and the line MUST only show while there are shared dashboards or something is being dragged that could be shared.

#### Scenario: Sidebar sections

- **WHEN** the user opens Studio
- **THEN** the sidebar shows the sidebar toggle at the top
- **AND** the source list below it
- **AND** the pages section below the source list
- **AND** the shared dashboards below the pages section
- **AND** a divider, then New dashboard and the other dashboards, below the shared dashboards

### Requirement: Vertical scroll fades

The sidebar between the source list and footer, capped settings lists, widget legends, entry browser, computed entries, Add widget grid, tuning values, robot editor lists, run picker, video batch, LED strips, controller values, measurement targets, command results and dialog bodies SHALL fade edges with more rows. Forced colors and browsers without scroll-driven animations MUST show rows without a fade.

#### Scenario: Choose a run with the keyboard

- **WHEN** the user moves through a long list of runs
- **THEN** the date stays visible above the fade and the active run scrolls clear of both fades

#### Scenario: Scroll a dialog

- **WHEN** a dialog body scrolls
- **THEN** the header and footer stay clear of the fades

#### Scenario: Scroll tuning values

- **WHEN** a tuning heading sticks to the top of the pane
- **THEN** the top fade starts below the heading

#### Scenario: Scroll robot settings

- **WHEN** the inspector, device list or import preview overflows
- **THEN** its edges fade where more rows are available

#### Scenario: Scroll within an expanded group

- **WHEN** a group stays pinned above scrolling tree rows
- **THEN** the top fade starts below the pinned group

### Requirement: Scroll fade depth

The fade MUST reach 12% of the viewport height (up to 40 pixels) after 96 pixels of scrolling or half the range, whichever comes first.

#### Scenario: Scroll a short legend

- **GIVEN** a legend with 36 pixels of vertical overflow
- **WHEN** the user scrolls 18 pixels from the top
- **THEN** both edges show the full fade

#### Scenario: Scroll to the last dashboard

- **GIVEN** the sidebar has more rows than fit
- **WHEN** the user scrolls to the bottom
- **THEN** only the top fade remains

### Requirement: Sidebar row labels

A sidebar row's label that doesn't fit SHALL fade out at its end. On devices with hover, a row whose `…` button is hidden MUST let its label use that button's space until the row is hovered or focused, its menu is open, or it shows a badge like a shortcut.

#### Scenario: Long dashboard name

- **GIVEN** a dashboard's name is wider than its row
- **WHEN** the pointer is elsewhere
- **THEN** the name runs to the end of the row and fades out there
- **AND** hovering the row fades it out before the `…` button instead

### Requirement: Sidebar footer actions

The expanded or peeking sidebar footer SHALL offer Keyboard shortcuts (except in the phone layout) and Settings as the last item. Command palette SHALL appear only on touch devices outside the phone layout. Download app SHALL appear only in a desktop browser tab outside the phone layout. These actions MUST NOT appear in the collapsed rail. The footer SHALL offer an update action while an update downloads, needs a retry, or is ready. The update action MUST remain available in the rail.

#### Scenario: Update from the sidebar

- **GIVEN** an update is available in the desktop app
- **WHEN** Studio starts downloading the update
- **THEN** the button shows a spinner while Studio downloads the update, without restarting
- **AND** the expanded or peeking sidebar shows the download percentage at the right of the button when known, until the download finishes
- **AND** the collapsed rail shows only the spinner while the update downloads
- **AND** once the download finishes, the button offers to restart to update, and clicking it restarts Studio into the update

#### Scenario: Open the command palette on a tablet

- **GIVEN** Studio is running on a tablet outside the phone layout
- **WHEN** the user selects Command palette in the footer
- **THEN** Studio opens the command palette

#### Scenario: Open the footer on a computer

- **GIVEN** the primary pointer is a mouse or trackpad
- **WHEN** the user opens the sidebar
- **THEN** the footer doesn't show Command palette
- **AND** the command palette's keyboard shortcut still opens it

#### Scenario: Open keyboard shortcuts

- **WHEN** the user selects Keyboard shortcuts in the footer
- **THEN** Studio opens the same list as the keyboard shortcut

#### Scenario: Download an installer from the website

- **GIVEN** Studio is running in a regular desktop browser outside the phone layout
- **WHEN** the user opens Download app
- **THEN** the menu lists the macOS Apple silicon and Intel, Windows, Linux AppImage, and Linux .deb installers
- **AND** selecting an installer downloads it

#### Scenario: Open the footer in an installed app or on a mobile device

- **GIVEN** Studio is running in the desktop app, as an installed web app, or on a mobile device
- **WHEN** the user opens the sidebar
- **THEN** the footer does not show Download app, even at desktop widths

#### Scenario: Open the footer on a phone

- **GIVEN** Studio is using the phone layout
- **WHEN** the user opens the sidebar
- **THEN** the footer shows Settings
- **AND** it doesn't show Command palette, Keyboard shortcuts, or Download app

#### Scenario: Collapse the sidebar with What's new visible

- **GIVEN** the What's new card is visible
- **WHEN** the sidebar animates into the rail
- **THEN** the card shrinks toward its own bottom-left corner and fades out without crossing the footer actions
- **AND** the expanded-only actions fade out
- **AND** the actions stop taking up space once the sidebar reaches the rail layout

### Requirement: Add to home screen

The expanded or peeking sidebar footer SHALL offer Add to home screen only in a mobile browser tab when the browser offers an install prompt or Studio has manual instructions for that browser.

#### Scenario: Install from a mobile browser tab

- **GIVEN** the browser offers Studio an install prompt
- **WHEN** the user taps Add to home screen
- **THEN** the native install prompt opens
- **AND** the action disappears unless the browser offers another prompt

#### Scenario: The native install prompt fails to open

- **WHEN** the user taps Add to home screen and the browser cannot open the install prompt
- **THEN** Studio shows instructions for installing from the browser menu

#### Scenario: Install manually on a mobile device

- **GIVEN** the user opens Studio in a mobile browser that supports home-screen installation but doesn't provide an in-app install prompt
- **WHEN** the user taps Add to home screen
- **THEN** Studio shows instructions for using the browser's share or menu controls
- **WHEN** the user opens Studio from its installed app icon
- **THEN** the sidebar doesn't offer Add to home screen

### Requirement: Footer actions on hover

On devices with hover, Command palette, Keyboard shortcuts, Download app, Add to home screen, and Settings SHALL stay hidden until the sidebar is hovered, has keyboard focus, has one of its menus or dialogs open, or shows the What's new card. The actions MUST keep their space while hidden so the dashboard list stays still. An install action for a ready update MUST stay visible, and Settings MUST stay visible and highlighted while the settings page is open.

#### Scenario: Reveal Settings below an update

- **GIVEN** the expanded sidebar shows an update and Settings is hidden
- **WHEN** the pointer moves over the sidebar
- **THEN** the update slides up from the bottom row to reveal Settings
- **AND** it slides back down when Settings hides

#### Scenario: Reveal the footer actions

- **GIVEN** the sidebar is expanded, no update is ready, and the What's new card is hidden
- **WHEN** the pointer moves over the sidebar
- **THEN** the available footer actions fade in
- **AND** they fade out once the pointer leaves, unless one of their menus or dialogs is open

#### Scenario: Show the footer actions with What's new

- **GIVEN** the expanded sidebar shows the What's new card
- **WHEN** the pointer leaves the sidebar
- **THEN** the footer actions stay visible below the card

#### Scenario: Show Settings while it's open

- **GIVEN** the settings page is open and the What's new card is hidden
- **WHEN** the pointer leaves the sidebar
- **THEN** the other footer actions fade out
- **AND** Settings stays visible and highlighted

### Requirement: What's new

The bottom of the sidebar SHALL show a card announcing the newest product update until the user dismisses it. Dismissing it MUST hide the update, and it MUST stay hidden in other windows and after Studio is reopened. Users opening Studio for the first time MUST NOT see updates released before then.

#### Scenario: New update

- **GIVEN** an update was released since the user last dismissed the card
- **WHEN** the user opens Studio
- **THEN** the bottom of the sidebar shows the update's title and description

#### Scenario: Dismiss an update

- **GIVEN** the sidebar shows an update
- **WHEN** the user dismisses it
- **THEN** the card is hidden
- **AND** it isn't shown again until a newer update is released

#### Scenario: First launch

- **WHEN** the user opens Studio for the first time
- **THEN** no update is shown

#### Scenario: Collapsed sidebar

- **GIVEN** the sidebar is collapsed
- **AND** there's an update the user hasn't dismissed
- **THEN** the rail shows a What's new icon instead of the card
- **WHEN** the user selects the icon
- **THEN** the full sidebar is shown over the dashboard with the card

### Requirement: Window titles

Each Studio tab and window SHALL be titled after what it shows, so they can be told apart wherever they're listed: the dashboard's name or the page, then the top visible source's name and "+N" for the others in parentheses, then "DogLog Studio". Parts that don't apply MUST be left out. Log names MUST leave out their `.wpilog` or `.wpilogxz` extension. The macOS desktop app MUST leave out "DogLog Studio", since macOS already groups windows by app. It MUST update when they change.

#### Scenario: Two windows on the same log

- **GIVEN** Studio is open in two windows with the same log loaded
- **WHEN** one window shows the Auto tuning dashboard and the other shows the Drivetrain dashboard
- **THEN** their titles name their dashboards and the log, ex. "Auto tuning (match_q42) | DogLog Studio"

#### Scenario: Live source

- **GIVEN** a dashboard named Drivetrain is shown
- **WHEN** the user connects to the robot at 10.5.81.2
- **THEN** the window is titled "Drivetrain (Robot at 10.5.81.2) | DogLog Studio"

#### Scenario: Several sources

- **GIVEN** a dashboard named Drivetrain is shown
- **WHEN** the user opens `match_q42.wpilog`, then `match_q43.wpilog`
- **THEN** the window is titled "Drivetrain (match_q42 +1) | DogLog Studio"

#### Scenario: Nothing to name

- **GIVEN** a window shows no dashboard or page
- **WHEN** a log named `match_q42.wpilog` is loaded
- **THEN** the window is titled "match_q42 | DogLog Studio"
- **AND** before any source is loaded, it's titled "DogLog Studio: FRC robot log viewer" on the website and "DogLog Studio" in the desktop app

#### Scenario: First visit

- **GIVEN** someone opens the Studio website for the first time
- **WHEN** it shows the empty dashboard it starts with
- **THEN** the tab is titled "DogLog Studio: FRC robot log viewer", without "Empty dashboard"

#### Scenario: Rename the dashboard

- **GIVEN** a window shows a dashboard
- **WHEN** the user renames it
- **THEN** the window's title uses the new name

#### Scenario: Windows and Linux desktop app

- **GIVEN** the desktop app is running on Windows or Linux
- **WHEN** a window shows the Auto tuning dashboard with `match_q42.wpilog` loaded
- **THEN** the window is titled "Auto tuning (match_q42) — DogLog Studio", with a dash as desktop windows conventionally use instead of the web's "|"

#### Scenario: macOS desktop app

- **GIVEN** the desktop app is running on macOS
- **WHEN** a window shows the Auto tuning dashboard with `match_q42.wpilog` loaded
- **THEN** the window is titled "Auto tuning (match_q42)"

### Requirement: Pages section

The pages section SHALL show Logs and Cloud, then the pages of active extensions that the user hasn't hidden, sorted by extension name (see the extensions spec).

Settings and the Logs sync overview SHALL use the same centered page column and side padding so their headings line up when switching pages. Settings panels SHALL have a narrower maximum width and stay aligned with the start of the heading. Each heading and its actions MUST stay visible while the content scrolls.

#### Scenario: Open Settings

- **WHEN** the user selects Settings in the sidebar
- **THEN** the Settings page is shown in the main area
- **AND** Settings is marked as the selected sidebar item

#### Scenario: Open Logs

- **WHEN** the user selects Logs in the sidebar
- **THEN** the Logs page is shown, where the user manages log sync and opens synced logs

### Requirement: Dashboards section

The Dashboards section SHALL always list the user's device-only dashboards, regardless of which page or dashboard is currently shown. Shared dashboards are listed above it in the Shared section (see the shared-dashboards spec).

#### Scenario: Open a dashboard from a page

- **GIVEN** the Settings page is shown
- **WHEN** the user selects a dashboard in the sidebar
- **THEN** that dashboard is shown in the main area

#### Scenario: Switch between dashboards

- **GIVEN** a dashboard is shown
- **WHEN** the user selects a different dashboard in the sidebar
- **THEN** the selected dashboard is shown
- **AND** the active data source and timeline cursor are unchanged

### Requirement: Switching pages

Selecting a page or dashboard SHALL mark it as the selected sidebar item right away, while the shown page stays on screen and keeps responding to input until the new one is ready. The new page MUST then replace it whole, never partly shown.

#### Scenario: Open a large dashboard

- **GIVEN** Settings is shown
- **WHEN** the user selects a dashboard with many panes in the sidebar
- **THEN** that dashboard is marked as the selected sidebar item in the next frame, while Settings is still shown
- **AND** the dashboard replaces Settings with all of its panes at once

#### Scenario: Hover a dashboard before opening it

- **GIVEN** a dashboard is shown
- **WHEN** the user points at or focuses another dashboard in the sidebar
- **THEN** that dashboard is prepared in the background while the shown one stays on screen and keeps responding
- **AND** selecting it then shows it sooner than selecting it without pointing at it first
- **AND** moving the pointer or focus away discards what was prepared, unless the dashboard was selected

### Requirement: Reopen the last page

Opening the desktop app or installed web app to its start page SHALL show the page or dashboard the user was last on in any of its windows. Only dashboards, Logs, the robot editor, Settings, Cloud, and extension pages with their path and query MUST be remembered, not pages that act on a link. Visits to the start page from inside Studio MUST still show the first dashboard. The website MUST NOT reopen the last page, and pages visited on it MUST NOT change where the installed web app reopens.

#### Scenario: Reopen Studio on Logs

- **GIVEN** the user was on Logs when they closed Studio
- **WHEN** they open Studio again
- **THEN** Logs is shown

#### Scenario: Remembered dashboard was closed

- **GIVEN** the last dashboard the user was on has since been closed
- **WHEN** they open Studio again
- **THEN** the first dashboard is shown

#### Scenario: Reopen Studio after an invite link

- **GIVEN** the user opened a Cloud invite link and was still on Cloud when they closed Studio
- **WHEN** they open Studio again
- **THEN** Cloud is shown without the invite

#### Scenario: Open the website

- **GIVEN** the user was on Logs in the website
- **WHEN** they open the website's root again
- **THEN** the first dashboard is shown

#### Scenario: Go back to dashboards after reopening

- **GIVEN** Studio reopened to Settings
- **WHEN** the user selects "Back to dashboards" from a page that wasn't found
- **THEN** the first dashboard is shown

### Requirement: Selecting on press

A mouse SHALL select a sidebar page or dashboard when its button is pressed, not when it's released, and dragging a dashboard from that press MUST still reorder it. Presses with a modifier key or another button MUST keep their own meaning, ex. selecting several dashboards or opening the context menu. Touches and pens MUST select on release, so they can still scroll the sidebar, and the keyboard MUST still select with Enter.

#### Scenario: Press a dashboard

- **GIVEN** the Logs page is shown
- **WHEN** the user presses the mouse button on a dashboard in the sidebar
- **THEN** that dashboard starts opening before the button is released

#### Scenario: Drag a dashboard that isn't open

- **GIVEN** the Logs page is shown
- **WHEN** the user presses a dashboard in the sidebar and drags it to another spot in its section
- **THEN** that dashboard opens when it's pressed
- **AND** it's moved to the spot it's dropped on

### Requirement: Unknown pages

Opening a URL that matches no page SHALL show a "Page not found" empty state in the main area, with the sidebar still shown and an action that goes back to dashboards. Unknown asset paths, like missing `/assets/*` files, MUST still return a 404 status instead of the app.

#### Scenario: Open a broken link

- **WHEN** the user opens `/this-does-not-exist`
- **THEN** the main area shows that the page wasn't found
- **AND** the sidebar is shown as usual

#### Scenario: Go back from a broken link

- **GIVEN** the user opened a URL that matches no page
- **WHEN** the user selects "Back to dashboards"
- **THEN** the dashboards are shown, replacing the broken link in the history

### Requirement: App crash recovery

If an error escapes a route while it loads or renders, Studio SHALL replace the app layout with a recovery screen. The screen SHALL explain what happened, offer to reload Studio, and show selectable error details on demand, including a stack trace when available. Outside embeds, it SHALL also offer to check for updates using the same download and restart steps as About.

#### Scenario: A route crashes

- **WHEN** a route throws an error that isn't handled in the route
- **THEN** the recovery screen replaces the app layout and offers to reload Studio
- **AND** opening Error details shows the error and its available stack trace
- **AND** outside an embed, checking for updates shows the result even though the normal app layout isn't shown

### Requirement: Dashboard view chrome

When a dashboard is shown, the main area SHALL show the dashboard's panes and a collapsible entry browser panel on the right.

#### Scenario: Dashboard view with a source

- **GIVEN** a data source is open
- **WHEN** the user opens a dashboard
- **THEN** the dashboard's panes fill the main area
- **AND** the timeline bar spans the window below the panes and both sidebars

#### Scenario: Pages hide dashboard chrome

- **WHEN** the user opens the Settings page
- **THEN** the timeline bar and entry browser are not shown

### Requirement: Collapsible sidebar

Outside the phone layout, users SHALL be able to collapse the sidebar to a narrow icon-only rail and expand it again. An icon-only toggle button at the top of the sidebar MUST stay in place in both states, named by a tooltip with its keyboard shortcut. Hovering the collapsed rail MUST temporarily expand it over the dashboard without resizing the dashboard, and the collapsed state MUST persist. Since touch can't hover, tapping the rail outside its buttons MUST expand it the same way.

#### Scenario: Collapse for more space

- **WHEN** the user collapses the sidebar
- **THEN** it shrinks to an icon-only rail
- **AND** the dashboard area grows to use the freed space as the sidebar shrinks, without passing under the app's name above the sidebar
- **AND** the dashboard area only changes width, including on macOS where the window controls stay in its top left corner
- **AND** collapsing animates like expanding in reverse: labels fade and are clipped as the sidebar shrinks, and the layout switches to icons only after it reaches the rail width
- **AND** the toggle stays at the top, with a tooltip reading "Expand sidebar"

#### Scenario: Scroll a crowded rail

- **GIVEN** the sidebar is collapsed and its rows need to scroll vertically
- **WHEN** the vertical scrollbar takes up space beside the rows
- **THEN** the icons fit beside it without a horizontal scrollbar

#### Scenario: Peek on hover

- **GIVEN** the sidebar is collapsed
- **WHEN** the user hovers the rail
- **THEN** the full sidebar grows out of the rail over the dashboard, as an opaque drawer
- **AND** the drawer's lower edge lines up with the dashboard panes, leaving their gap above the timeline when it is visible, and reaches the window's bottom edge otherwise
- **AND** the dashboard layout does not change
- **AND** dashboard icons move to make room for folder rows and indentation as the drawer opens
- **AND** the rail also peeks when the sidebar collapses under the pointer, even if the pointer stays still

#### Scenario: Stop peeking on pointer exit

- **GIVEN** the sidebar is peeking and the user has no sidebar popup open, isn't renaming a dashboard, and isn't dragging one
- **WHEN** the pointer leaves the sidebar
- **THEN** it immediately starts shrinking back into the rail
- **AND** the rail shows changes made while peeking, like a newly selected page or dashboard

#### Scenario: Peek with touch

- **GIVEN** the sidebar is collapsed on a tablet
- **WHEN** the user taps the rail between its buttons
- **THEN** the full sidebar grows out of the rail like it does on hover
- **WHEN** the user taps outside the sidebar, or a page or dashboard in it
- **THEN** it shrinks back into the rail, and stays there even though the browser still treats the tapped spot as hovered

#### Scenario: Remember collapsed state

- **GIVEN** the user collapsed the sidebar
- **WHEN** Studio is reopened
- **THEN** the sidebar is still collapsed

#### Scenario: Toggle instantly with the keyboard

- **WHEN** the user toggles the sidebar with its keyboard shortcut
- **THEN** it collapses or expands without animating
- **AND** toggling it by clicking still animates

### Requirement: Sidebar on phones

Studio on the web SHALL use the phone layout in viewports narrower than 800 CSS pixels, or shorter than 480 CSS pixels when the primary pointer is coarse, as on a phone in landscape. In that layout, the sidebar MUST start closed regardless of the saved docked layout. Its toggle MUST stay in the top bar without reserving a rail beside the main area. Opening or closing it MUST NOT change the saved docked layout.

#### Scenario: Navigate from the sidebar on a phone

- **GIVEN** Studio is using the phone layout
- **WHEN** the user taps the sidebar toggle
- **THEN** the sidebar slides in from the edge its toggle is on and has a button to close it
- **WHEN** the user navigates to another page or dashboard
- **THEN** the sidebar closes, revealing the selected destination

### Requirement: iOS app zoom

The iOS app MUST keep the page at its initial scale while allowing widgets to handle their own zoom gestures. The website MUST allow page zoom.

#### Scenario: Pinch outside a widget

- **GIVEN** the iOS app is showing Settings
- **WHEN** the user pinches outward
- **THEN** the page stays at its initial scale

### Requirement: Native mobile navigation

Both native apps SHALL offer Dashboards, Logs, Cloud and Settings as top-level destinations. Phones MUST use a native bottom bar for top-level destinations. In wide windows, iPad MUST use a tab bar and Android MUST use a navigation rail. Both wide layouts SHALL let users hide and show the list of sources and dashboards beside the selected dashboard. The entry browser MUST open directly from a dashboard, with its own search and tree.

#### Scenario: Focus on a dashboard on a phone

- **WHEN** the user opens a dashboard
- **THEN** the bottom tab bar hides and the dashboard uses the available height
- **WHEN** the user goes back with the system gesture or the toolbar arrow
- **THEN** the dashboard list and bottom navigation bar reappear
- **AND** the same dashboard stays selected

#### Scenario: Add a source on iOS

- **GIVEN** a source is open
- **WHEN** the user taps anywhere in the Add a source row below the sources
- **THEN** the source menu opens

#### Scenario: Log names on mobile

- **GIVEN** the user opened `FRC_20260315_143000_CAPH_Q12.wpilog` on iOS or Android
- **THEN** its row shows the same name and details as the web app's source list, ex. `CAPH Q12` with the local date and time
- **AND** its menu shows the original filename
- **AND** saving, sharing, and uploading the log keep the original filename

#### Scenario: Source actions on mobile

- **GIVEN** the same sources open on iOS and Android
- **THEN** their rows show the same names, connection states, and connection details
- **AND** their menus offer the same actions

#### Scenario: Open a log with an open log's name on mobile

- **GIVEN** `qual12.wpilog` is open and hidden
- **WHEN** the user opens a file named `qual12.wpilog` from another folder
- **THEN** Studio shows the open log again instead of adding a second row, the same as on the web

#### Scenario: Dashboard list headings

- **GIVEN** no shared dashboards
- **WHEN** the dashboard list is showing
- **THEN** the dashboards have no section heading, since the page title already names them
- **WHEN** the team or robot has shared dashboards
- **THEN** the list labels the Shared and Local sections

#### Scenario: Reorder logs and dashboards on Android

- **GIVEN** several open logs, or dashboards that can be reordered or shared
- **WHEN** the user chooses Reorder from the menu above the list
- **THEN** each movable log and dashboard shows a drag handle instead of its menu, and Done replaces the menu above the list
- **WHEN** the user drags a log by its handle onto another log
- **THEN** it takes that log's place, and the live session stays above the logs
- **WHEN** the user taps Done, goes back or switches pages
- **THEN** the drag handles disappear

#### Scenario: Switch dashboards on a tablet

- **GIVEN** a wide window with Dashboards selected
- **WHEN** the user selects a different dashboard in the list
- **THEN** the detail pane shows that dashboard and the list highlights it
- **AND** the tab bar or rail still shows Dashboards as the current destination
- **WHEN** the user switches to Logs
- **THEN** the dashboard list disappears and the primary navigation stays available

#### Scenario: Switch destinations

- **GIVEN** a user paused a log on a dashboard and opened a folder in Logs
- **WHEN** they switch to Settings and back to Logs
- **THEN** Logs still shows the folder
- **WHEN** they choose Dashboards and reopen the selected dashboard if the list is showing
- **THEN** the same pane appears at the paused position

#### Scenario: Expand the dashboard on an Android tablet

- **WHEN** the user hides the dashboard list from the top app bar
- **THEN** the dashboard fills the space beside the navigation rail
- **AND** the same button restores the list without changing the selected dashboard or playback position

#### Scenario: Resize a window

- **GIVEN** a dashboard with a log open
- **WHEN** the window changes between compact and wide layouts
- **THEN** Studio keeps the selected dashboard, open sources and playback position

#### Scenario: Launch on a phone

- **WHEN** a user launches the app on a phone without opening a file or link or restoring a live session
- **THEN** the dashboard list shows Open log and Connect to robot above the dashboards, and the bottom navigation bar is visible
- **AND** on first launch, selecting the empty dashboard opens the Add widget grid

#### Scenario: First launch in a wide window

- **WHEN** a user opens a new installation in a wide window
- **THEN** the dashboard list appears beside the empty dashboard with its Add widget grid

#### Scenario: Resume a live session on a phone

- **WHEN** Studio restores a live session at launch
- **THEN** the phone opens the dashboard viewer directly

#### Scenario: Inspect an entry

- **GIVEN** a dashboard with a log open
- **WHEN** the user opens the entry browser and searches for an entry
- **THEN** they can inspect the entry at the current playback position or scrub to another time
- **AND** dismissing the browser returns to the same dashboard at the chosen time

#### Scenario: Open a second source

- **GIVEN** a dashboard with several panes and a log open
- **WHEN** the user chooses Add a source in the sidebar and opens a log
- **THEN** the dashboard stays open with the same pane selected
- **AND** the new log appears with the other sources above the dashboards

#### Scenario: Open Cloud

- **WHEN** the user chooses Cloud from the navigation bar
- **THEN** Studio opens Cloud directly
- **AND** they can switch directly to Logs, Settings or Dashboards

### Requirement: Native Settings form

The iOS and Android apps SHALL use a native Settings form on phones and tablets. Edits MUST use the same settings store, robot target validation, and team defaults as the rest of Studio. Settings MUST list the team's [Cloud robot projects](../cloud-robot-projects/spec.md#requirement-cloud-projects-in-settings). Local project folders, Simulator settings and agent connections belong on computers, where users work with robot code, run simulations and set up development tools.

#### Scenario: Check a team's robots from a tablet

- **GIVEN** a member of a team with a Cloud project named "Competition" containing robots "Practice" and "Competition bot"
- **WHEN** the member opens Settings on an iPad or Android tablet
- **THEN** the form lists "Competition" with both robot names
- **AND** it offers no local project folder picker, Simulator settings or agent connections

#### Scenario: Edit a robot connection

- **GIVEN** Settings is open
- **WHEN** the user enters 581 in Robot connection
- **THEN** the form shows that Connect uses 10.5.81.2
- **WHEN** the user switches to Dashboards and returns to Settings
- **THEN** the form still shows 581

### Requirement: Native iOS appearance

The native app SHALL offer System, Light, and Dark appearance and a separate visualization palette. The native shell SHALL use Studio's accent over system surfaces. Widgets SHALL use system fonts and match the surrounding surface. Both MUST follow system contrast and motion preferences. The native app MUST NOT offer custom or team interface themes.

#### Scenario: Change appearance with a saved graph

- **GIVEN** a saved graph has an explicitly colored series
- **WHEN** the user changes appearance in Settings and returns to the graph
- **THEN** the graph and playback controls use the chosen appearance
- **AND** the explicitly assigned series color is preserved

### Requirement: Native iOS Cloud access

The native app SHALL offer Cloud as a top-level destination, use the system authentication sheet and list team data only while membership and access are verified. The app MUST keep team document sync separate from the local widget viewer.

#### Scenario: Inspect a team dashboard

- **GIVEN** a signed-in team member has a log open
- **WHEN** they open a team dashboard
- **THEN** they can switch between all panes with the team's saved bindings, options, notes and computed entries
- **AND** saving a local copy leaves the team's layout unchanged

#### Scenario: Scroll Cloud settings

- **WHEN** a user scrolls the native Cloud page or focuses a text field
- **THEN** the content stays within the screen width at its initial scale
- **AND** long pages scroll vertically

#### Scenario: Browse team logs by run

- **WHEN** a user opens Team logs
- **THEN** the app groups runs by recency as in the Logs table, shows the event names and expands the latest dated section
- **AND** each section can be collapsed or expanded
- **AND** searching by match, event, date, or filename includes collapsed sections

#### Scenario: Open a team run

- **GIVEN** a run has two robot logs and a HOOT log
- **WHEN** the user taps it in Team logs
- **THEN** both robot logs open and the HOOT log isn't downloaded
- **AND** the run's menu offers to open all three logs, open or download any one, or copy the run's link

#### Scenario: Open a team log

- **WHEN** the user selects a log from accessible team storage
- **THEN** the app opens it temporarily and offers a separate Download action in its menu

#### Scenario: Download a team log

- **WHEN** the user chooses Download for a team log
- **THEN** the file appears in Files on iOS or Downloads on Android
- **AND** signing out removes the team lists and keeps downloaded copies

### Requirement: iOS dashboard viewer

The iOS app SHALL let users save named dashboards on the device, edit their widgets and entry selections, and reuse them across logs. Missing entries MUST remain saved until the user removes them. Native playback controls SHALL share the widgets' clock, speed and time scale.

#### Scenario: Edit the original dashboard on a phone

- **GIVEN** a dashboard with nested splits and an unavailable binding
- **WHEN** the user changes an entry in a different pane
- **THEN** the dashboard retains its split directions, sizes, other panes and unavailable binding
- **AND** undo restores the previous selection

#### Scenario: Share a dashboard with a team

- **WHEN** a verified member confirms sharing a local dashboard
- **THEN** the team receives the dashboard including its notes and computed entries
- **AND** subsequent edits sync with the team
- **WHEN** the member stops sharing it
- **THEN** the team dashboard is removed and a private copy remains on the device

#### Scenario: Browse a log on a phone

- **WHEN** the app opens without a source
- **THEN** the dashboard list shows buttons for Open log and Connect to robot, and a menu beside them offers Open from URL
- **WHEN** a log opens
- **THEN** the sidebar lists the new source and keeps the existing dashboards
- **AND** the entry browser offers a timeline below the entries

#### Scenario: Inspect the iOS timeline

- **WHEN** the user scrubs the timeline in the entry browser or a widget
- **THEN** a tooltip shows the time under the scrubber, accounting for skipped spans
- **AND** it lists the current robot mode or disconnection, active hub shift and alerts when available
- **AND** releasing the scrubber dismisses the tooltip without moving the surrounding controls

#### Scenario: Toggle the last visible log

- **WHEN** the user hides the last visible source
- **THEN** the source row stays in place and the timeline stays visible but disabled
- **AND** the app does not dim the page or show the log import indicator

#### Scenario: Open a local log on iOS

- **WHEN** the user opens a WPILOG, WPILOGXZ or HOOT file
- **THEN** Studio opens the file in place and remembers its reference when access persists
- **AND** the dashboard list shows the new log
- **AND** switching between pages preserves the current log and playback position

#### Scenario: Edit the visible widget on a phone

- **WHEN** the user opens the entry browser from a widget
- **THEN** the browser identifies the target pane and checks its bound entries
- **AND** each change applies immediately at the same playback time
- **AND** changing logs preserves entry colors, visibility and connections for unavailable entries

#### Scenario: Browse entries on a phone

- **WHEN** a user browses a log or chooses entries for a widget in the iOS app
- **THEN** the app groups entries into expandable folders by path and shows each folder's entry count
- **AND** searching reveals matches under their parent folders without changing which folders are open after search
- **AND** the picker marks folders containing selected entries

#### Scenario: Inspect samples in the entry tree

- **WHEN** a user searches by abbreviated path or a struct or protobuf type
- **THEN** the tree highlights matching path characters and shows values at the playback cursor
- **AND** the user can scrub from the log browser and open a widget at that same time
- **AND** entries without a sample at the cursor show a dash

#### Scenario: Manage entries on iOS

- **WHEN** the user swipes or long-presses an entry or group
- **THEN** they can pin, hide or restore it across logs and launches
- **AND** long-pressing an entry offers its type, sample count, metadata when available and copy actions for its name and full value
- **AND** moving entries between sections does not change saved widget bindings

#### Scenario: Compare signals on a phone

- **WHEN** the user chooses Edit entries on a graph
- **THEN** the full entry picker opens directly so they can choose compatible entries
- **AND** the graph keeps the current playback position
- **WHEN** they pinch to zoom
- **THEN** the graph zooms around the pinch or follows the newest samples when live
- **AND** pausing a live graph holds that interval until the user navigates or resumes

#### Scenario: Pinch a numeric graph in a native app

- **WHEN** the user pinches a graph on iOS or Android
- **THEN** the plot and time axis update during the gesture
- **AND** the time under the pinch stays anchored unless the window reaches a log boundary
- **AND** releasing keeps the previewed window without moving the playback cursor

#### Scenario: Reset a graph in a native app

- **GIVEN** the user has zoomed in on a graph
- **WHEN** the user chooses Reset view in the graph's context menu
- **THEN** the graph shows the full log or the latest 30 seconds of live data without moving the cursor

#### Scenario: Inspect a numeric graph during iOS playback

- **WHEN** the user starts playback on an iOS graph
- **THEN** the timeline, cursor and tooltip advance together while the cursor is in view
- **WHEN** the user drags on the plot
- **THEN** playback pauses and the tooltip shows the visible series at the selected time
- **AND** tapping again dismisses the tooltip without moving the cursor

#### Scenario: Keep graph colors across platforms

- **GIVEN** a numeric graph with a chosen series color
- **WHEN** the user opens it on iOS
- **THEN** the line and legend use that series' palette slot in the current visualization palette
- **AND** a color or visibility change stays with the entry path when the dashboard is saved and reopened
- **AND** inspecting a time reads the logged value even when several samples occupy one pixel

#### Scenario: Connect from Dashboards on iOS

- **WHEN** the user chooses Connect to robot in Dashboards
- **THEN** Studio accepts a team number or IPv4 address without offering a local simulator

#### Scenario: Review one moment across widgets

- **GIVEN** a saved dashboard with two widgets
- **WHEN** the user pauses, scrubs the timeline and switches widgets
- **THEN** the second widget shows the same log time
- **WHEN** the user reopens the dashboard after restarting the app
- **THEN** the widgets, their order, display options and entry selections are restored

#### Scenario: Review a different log

- **WHEN** a saved dashboard has entries missing from the open log
- **THEN** the dashboard list keeps its usual labels without missing entry counts
- **AND** the user can edit those entries or open another log without changing the dashboard

### Requirement: Native mobile command palette

Both native apps SHALL keep the command palette off the compact toolbar and provide direct access to common actions. The command palette MUST stay available from a keyboard's shortcut, and from the sidebar on wider layouts, where it's faster than tapping.

#### Scenario: Command palette from a keyboard

- **GIVEN** a compact native window with a keyboard connected
- **WHEN** the user presses the command palette's shortcut
- **THEN** the command palette opens
- **WHEN** the user closes the palette
- **THEN** the previous page is still open

### Requirement: Native mobile command palette contents

The native command palettes SHALL follow the command-palette spec's contents, order, item details, highlighted matches, nested choices, and widget commands for the features each app has, including finding commands by related words. A search MUST rank exact names first, then names that start with the search, then other matches. Phones MUST hide shortcuts.

#### Scenario: Search the native command palette

- **GIVEN** `logs-test.wpilog` is a recent log
- **WHEN** the user searches the palette for "logs" and submits
- **THEN** the Logs page opens
- **WHEN** the user searches the palette for "preferences"
- **THEN** Settings is listed first

#### Scenario: Read a native command palette row

- **GIVEN** an iPad with an unlocked dashboard whose focused pane can be split
- **WHEN** the user searches the palette for "split left"
- **THEN** Split left shows its icon, its matched letters highlighted, ⇧⌘←, and Command

#### Scenario: Change a widget option from the native command palette

- **GIVEN** the open pane holds a Field widget
- **WHEN** the user chooses Orientation in the palette
- **THEN** the palette lists the orientations with the current one checked
- **WHEN** the user chooses Red left
- **THEN** the palette closes and the field's orientation is Red left

### Requirement: Native mobile dashboard screen

On phones, the dashboard SHALL fill the available space. The top bar MUST provide access to navigation and dashboard actions. Selecting a dashboard MUST show it and dismiss compact navigation.

#### Scenario: Switch panes while reviewing a log

- **GIVEN** a compact window with several panes and playback paused
- **WHEN** the user taps a pane icon or swipes the header
- **THEN** the chosen pane appears at the same playback position
- **AND** a temporary map shows its place in the dashboard

#### Scenario: Edit a split dashboard

- **GIVEN** a wide window showing a split dashboard
- **WHEN** the user adds an empty pane, a widget awaiting entries, or a notepad
- **THEN** the other panes remain visible and the new pane occupies its saved position
- **AND** the dashboard has no separate pane switcher

#### Scenario: Change timeline options during playback

- **WHEN** the user changes alert visibility, active hub shifts, or idle skipping from the timeline
- **THEN** playback and Settings reflect the same choice

#### Scenario: Switch dashboards

- **GIVEN** a log is open and there are two dashboards
- **WHEN** the user opens the sidebar and selects the other dashboard
- **THEN** the top bar shows its name and the log stays open

### Requirement: iOS menus

The iOS app SHALL show context menus and options menus as iOS menus, with the same items as the web app's. Separators MUST become the menu's sections, and choices, colors, and submenus MUST become submenus with the picked item checked. Long-pressing, or right-clicking with a pointer on iPad, MUST open context menus.

#### Scenario: Long-press a dashboard on an iPhone

- **GIVEN** the iOS app's sidebar
- **WHEN** the user long-presses a dashboard
- **THEN** an iOS menu with the dashboard's actions opens at their finger

### Requirement: Dashboard icons across platforms

The web, iOS, and Android apps SHALL use the same artwork for widgets, empty dashboards, and empty panes. The native apps SHALL use platform symbols for standard controls such as the actions menu.

#### Scenario: Identify a widget on a phone

- **GIVEN** a dashboard with a graph as its largest pane and a smaller table
- **THEN** the dashboard row and graph pane button show the same graph icon as the widget picker
- **AND** locking the dashboard keeps the graph icon visible

### Requirement: Row actions on touchscreens

Long-pressing a dashboard, folder, source, log, entry, or pane editor row with an actions menu SHALL offer the same actions as the menu button. Releasing the press MUST NOT trigger the row's tap action.

#### Scenario: Open folder actions

- **GIVEN** a collapsed dashboard folder
- **WHEN** the user long-presses its row
- **THEN** the folder menu opens and the folder stays collapsed

### Requirement: Dashboard bottom safe area

The dashboard and timeline controls SHALL stay above the bottom safe area in the web app, even when no source is open and the timeline is hidden. They MUST share a single inset rather than each reserving space for it.

#### Scenario: Open a log on a phone with a bottom inset

- **GIVEN** a phone with a bottom safe area is showing a dashboard with no source open
- **THEN** the dashboard controls are above the bottom safe area
- **WHEN** the user opens a log
- **THEN** the timeline ends at the top of the bottom safe area, without a second inset between it and the dashboard

### Requirement: Swipe to open sidebars

In the web app, including when installed, users SHALL be able to swipe inward on app chrome or on phone surfaces without competing gestures. Swipes MUST start outside controls and clear of screen edges. On phones the drawer MUST follow the finger, open past halfway or on an inward flick, and otherwise slide back closed. Vertical gestures and mouse drags MUST NOT open drawers. Buttons MUST still open them.

#### Scenario: Cancel opening a drawer

- **WHEN** the user drags a phone drawer partway open, then draws it back and releases it before halfway without flicking
- **THEN** the drawer slides closed and the page accepts input again

#### Scenario: Open a sidebar on a phone

- **GIVEN** Studio is using the phone layout
- **WHEN** the user swipes right from the left half of the top bar, or swipes left from the right half on a page with an entry browser
- **THEN** the corresponding panel opens as if the user tapped its button

#### Scenario: Open the sidebar from a page

- **GIVEN** Studio is showing a phone page without panes, such as Settings
- **WHEN** the user swipes right on the page outside controls, including in its scrolling content
- **THEN** the sidebar opens
- **AND** vertical swipes still scroll the page

#### Scenario: Open a sidebar from a pane surface

- **GIVEN** Studio is showing an empty pane, widget placeholder, Controller display, Swerve drawing, or live Camera feed in the phone layout
- **WHEN** the user swipes right or left from that surface outside controls
- **THEN** a rightward swipe opens the sidebar and a leftward swipe opens the entry browser, regardless of which half the swipe started on

#### Scenario: Keep widget interactions on their own surfaces

- **GIVEN** the user starts a gesture on interactive widget content, such as a graph plot, a Swerve legend, or an editor
- **WHEN** the gesture moves horizontally
- **THEN** it does not open either sidebar

#### Scenario: Open a collapsed sidebar on a tablet

- **GIVEN** Studio is using the docked layout on a touch device and either sidebar is collapsed
- **WHEN** the user swipes inward from a blank area of its rail
- **THEN** the left sidebar peeks without changing the saved layout, or the entry browser expands in place

### Requirement: Swipe to close panels

Panels that slide in over Studio, like the sidebar and entry browser in the phone layout and the sync settings, SHALL close when swiped toward the edge they came from, following the finger without moving past that edge. Swipes MUST start on the panel or the scrim beside it, never at the screen's edge, which browsers and installed web apps use to go back. Vertical swipes MUST still scroll, a mouse drag MUST NOT move the panel, and each panel MUST also have a close button.

#### Scenario: Swipe the sidebar closed on a phone

- **GIVEN** the sidebar is open in the phone layout
- **WHEN** the user flicks it toward the edge it came from
- **THEN** it slides out from where the finger left it

#### Scenario: Change your mind mid-swipe

- **GIVEN** the entry browser is open in the phone layout
- **WHEN** the user drags it less than halfway toward its edge and lets go slowly
- **THEN** it slides back and stays open, instantly when reducing motion

#### Scenario: Slow swipe past halfway

- **GIVEN** the sync settings are open on a touch device
- **WHEN** the user slowly drags them more than halfway toward their edge and lets go
- **THEN** they close

### Requirement: Navigation history

Like a browser, Back and Forward SHALL move through the pages the user visited in the window. They MUST always change the page, skipping dashboards that have since been closed and visits to the page already shown, and be disabled when there's nowhere to go. The desktop app SHALL show Back and Forward buttons after the app's name at the top of the expanded sidebar, since it has no browser buttons.

#### Scenario: Buttons on Windows and Linux

- **GIVEN** the user is using the desktop app on Windows or Linux
- **WHEN** the sidebar is expanded
- **THEN** Back and Forward are shown after the app's name at the top of the sidebar

#### Scenario: Go back

- **GIVEN** the user opened Settings, then a dashboard
- **WHEN** the user presses Back
- **THEN** Settings is shown
- **AND** pressing Forward shows the dashboard again

#### Scenario: Skip a closed dashboard

- **GIVEN** the user opened dashboard A, then dashboard B, then dashboard C
- **AND** B has been closed
- **WHEN** the user presses Back
- **THEN** A is shown

#### Scenario: Skip the page already shown

- **GIVEN** the user opened Settings, then dashboard A
- **AND** opened a new dashboard and closed it, which showed A again
- **WHEN** the user presses Back
- **THEN** Settings is shown

#### Scenario: Nowhere to go

- **GIVEN** the user hasn't gone back
- **THEN** Forward is disabled

### Requirement: macOS title bar

The macOS desktop app SHALL draw the window controls over the top of the sidebar instead of showing a title bar. The sidebar toggle MUST be shown beside the window controls, along with Back and Forward buttons, and the top of the sidebar MUST be draggable like a title bar. The expanded sidebar MUST be wide enough to show the app's name between the toggle and Back. While the sidebar is collapsed, they MUST stay in the main area's top left corner without the app's name.

#### Scenario: Sidebar expanded

- **GIVEN** the user is using the desktop app on macOS
- **THEN** the window controls are shown at the top of the sidebar
- **AND** the sidebar toggle is shown after them, followed by the app's name, Back, and Forward

#### Scenario: Drag the window from a widget header

- **GIVEN** the user is viewing a dashboard in the desktop app on macOS
- **WHEN** the user drags the blank space in a widget header
- **THEN** the window moves
- **AND** the widget's move handle and action buttons retain their own interactions

#### Scenario: Sidebar collapsed

- **GIVEN** the user is using the desktop app on macOS
- **WHEN** the user collapses the sidebar
- **THEN** the window controls, the sidebar toggle, Back, and Forward stay at the top left of the window, and the app's name is hidden
- **AND** the main area keeps its height, and the top left widget or the page has a notch cut out of its corner around them, with its border following the notch, so nothing is drawn under the window controls
- **AND** the title in that widget's or page's header starts after the notch
- **AND** while the sidebar collapses or expands, the notch grows or shrinks with them and the title stays just after it, as the app's name shrinks or grows without being truncated
- **AND** the sidebar's items stay in place when it expands

#### Scenario: Fullscreen

- **GIVEN** the user is using the desktop app on macOS
- **WHEN** the window is fullscreen
- **THEN** the space for the window controls is removed, and the collapsed sidebar's toggle is shown in the rail instead of over the main area

### Requirement: Context menus

Context menus SHALL be shown as in-app menus, in the desktop app and on the web, so they match the rest of the app. Right-clicking an open menu, or what it was opened from, MUST show the browser's menu instead.

#### Scenario: Context menu

- **WHEN** the user right-clicks a dashboard in the sidebar
- **THEN** an in-app menu is shown

#### Scenario: Right-click twice

- **GIVEN** the user right-clicked a dashboard in the sidebar
- **WHEN** the user right-clicks it again while its menu is open
- **THEN** the in-app menu closes and the browser's menu is shown

#### Scenario: Right-click something else

- **GIVEN** the user right-clicked a dashboard in the sidebar
- **WHEN** the user right-clicks another dashboard while the menu is open
- **THEN** the other dashboard's in-app menu is shown

#### Scenario: Dashboard options menu

- **WHEN** the user clicks a dashboard's options button in the sidebar
- **THEN** the same menu is shown beside the button

### Requirement: Menu items are text only

Items in context menus and dropdown menus SHALL NOT show icons, so they stay easy to scan.

#### Scenario: Open a dropdown menu

- **WHEN** the user opens the dashboard options menu in the sidebar
- **THEN** each item shows only its label and keyboard shortcut, if any

#### Scenario: Open a context menu

- **WHEN** the user right-clicks a dashboard pane
- **THEN** each item shows only its label and keyboard shortcut, if any

### Requirement: Long error messages

An error message that pops up with details SHALL show at most 4 lines of them, cut off after that, and MUST offer Copy, which copies the message and all of its details.

#### Scenario: Copy a build error

- **GIVEN** an error message whose details are 30 lines of a build's output
- **WHEN** the user presses Copy
- **THEN** the message shows 4 lines of the details, and the clipboard has all 30
