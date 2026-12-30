# embedding Specification

## Purpose

Let teams put Studio's dashboards inside their own web apps, such as a match review tool that already plays match video, so their users review logs without switching apps. The host app owns every piece of state: the logs, dashboards, robots, options, and, when it wants to, the timeline. Studio shows them. Cloud is for teams that use Studio itself, so embeds don't include it.

## Requirements

### Requirement: Embed page

Studio SHALL offer an embed page at `/embed` that any website can show in an iframe. It MUST show only the shown dashboard and the parts its options turn on (the timeline bar, the dashboard switcher, and the entry browser). Every other Studio page MUST refuse to be shown in a frame.

#### Scenario: Frame the embed page

- **GIVEN** a site at `https://review.example.com`
- **WHEN** it shows `https://doglog.studio/embed` in an iframe
- **THEN** the iframe shows Studio's embed page

#### Scenario: Frame another page

- **WHEN** a site shows `https://doglog.studio/settings` in an iframe
- **THEN** the browser refuses to show it

### Requirement: Host package

Studio SHALL publish a host package, `@team581/doglog-studio-embed`, that creates the embed's iframe in a container element the host gives it, with the attributes the embed needs, and returns an object with a method for every host command and a way to listen for every event. The message protocol MUST also be documented, so a host can create the iframe and send messages without the package.

#### Scenario: Mount an embed

- **WHEN** a host calls `mountStudio(container, { options, sources, dashboards })`
- **THEN** an iframe showing the embed page is added to `container`
- **AND** once it connects, it shows the host's dashboards and sources with those options

### Requirement: React component

The host package SHALL include a React component, from `@team581/doglog-studio-embed/react`, that takes the embed's options, sources, dashboards, robots, and playback state as props and its events as callbacks. When a prop changes, the component MUST send only what changed, matching sources by their host ID and robots by their name. Its ref MUST give the same object as `mountStudio()`, for commands that aren't props. The package MUST NOT need React unless the component is used.

#### Scenario: Add a source by changing a prop

- **GIVEN** a component showing `qual12.wpilog` with ID `wpilog`
- **WHEN** the host adds `qual12-rio.hoot` with ID `hoot` to its `sources` prop
- **THEN** the embed opens `qual12-rio.hoot` without reopening `qual12.wpilog`

### Requirement: Connecting

The embed SHALL connect to the window that framed it, and MUST then only accept messages from that window and origin and send messages only to them. The host and the embed MUST exchange protocol versions when they connect. When their major versions differ, the embed MUST refuse to connect and say which major version of the host package works with it. The host package's major version MUST be the protocol's major version.

#### Scenario: Mismatched versions

- **GIVEN** the embed speaks protocol version 2
- **WHEN** a host using version 1 of the host package connects
- **THEN** the embed doesn't connect
- **AND** the host gets an error saying version 2 of `@team581/doglog-studio-embed` is needed

#### Scenario: Message from another frame

- **GIVEN** an embed connected to `https://review.example.com`
- **WHEN** another frame on the page sends it a command
- **THEN** the embed ignores the message

### Requirement: Host commands

Each host command SHALL reply once its effect is complete, ex. once a log is fully opened, saying whether it succeeded, and explaining why when it didn't. Invalid input MUST be rejected with an explanation and change nothing. The embed MUST NOT time out commands itself.

#### Scenario: Open a log that doesn't exist

- **WHEN** a host adds a source from a URL that returns 404
- **THEN** the command fails with an error saying the log couldn't be downloaded

### Requirement: Reconnect after a reload

When the embed's page reloads, such as after a crash, the host package SHALL connect again and send its latest options, sources, dashboards, robots, and playback state, then tell the host it reconnected.

#### Scenario: The iframe reloads

- **GIVEN** an embed showing `qual12.wpilog` with the cursor at 42 seconds
- **WHEN** the iframe reloads
- **THEN** it shows `qual12.wpilog` with the same dashboards, options, and cursor
- **AND** the host gets a reconnect event

### Requirement: Embed options

The host SHALL pass the embed's options when it connects, and MUST be able to change any of them later without reloading. Options the host leaves out MUST use their defaults.

#### Scenario: Embed a widget without a frame

- **GIVEN** a dashboard with a single pane
- **WHEN** the host enables `frameless`
- **THEN** the widget fills the dashboard area without outer spacing, pane header, border, rounded corners or shadow
- **AND** the timeline, sidebar and entry browser still follow their own options

#### Scenario: Keep controls for split panes

- **GIVEN** an embed with `frameless` enabled
- **WHEN** the host switches to a split layout
- **THEN** the panes show their usual headers, controls and spacing
- **AND** disabling or omitting `frameless` restores the usual frame for single panes too

#### Scenario: Hide the timeline bar later

- **GIVEN** an embed showing the timeline bar
- **WHEN** the host changes the timeline bar option to hidden
- **THEN** the timeline bar disappears without reloading the embed

### Requirement: Timeline bar option

The timeline bar option SHALL be `visible` or `hidden`, defaulting to `visible`. A hidden timeline bar MUST NOT change how the cursor is controlled.

#### Scenario: The host has its own scrubber

- **GIVEN** the timeline bar option is `hidden`
- **WHEN** the embed shows a dashboard
- **THEN** the dashboard fills the embed without a timeline bar

### Requirement: Cursor control option

The cursor control option SHALL be `shared` or `host`, defaulting to `shared`. With `shared`, both the host and the user in the embed MUST be able to move the cursor and play or pause. With `host`, the embed MUST only follow the host, and nothing in it may move the cursor or change playback: the timeline bar, clicking a graph or table row, the console's message stepping, media keys, and keyboard shortcuts.

#### Scenario: Click a graph with host cursor control

- **GIVEN** cursor control is `host`
- **WHEN** the user clicks a graph at 30 seconds
- **THEN** the cursor doesn't move

#### Scenario: Click a graph with shared cursor control

- **GIVEN** cursor control is `shared`
- **WHEN** the user clicks a graph at 30 seconds
- **THEN** the cursor moves to 30 seconds
- **AND** the host gets the new playback state

### Requirement: Embed times

Every time in the protocol SHALL be in seconds on the time base's own clock: its log's timestamps divided by 1,000,000, the same times agent commands use (see the agent-control spec). The embed MUST tell the host the time base's start and end whenever they change.

#### Scenario: Convert to a video's time

- **GIVEN** a log whose timestamps start at 3,200,000 µs
- **WHEN** the embed reports the time base's range
- **THEN** its start is 3.2

### Requirement: Playback state

The host and the embed SHALL describe playback the same way in both directions, as the cursor's time, whether it's playing, and the playback rate. The sender MUST send it when any of them changes and on every seek, and at least every 500 ms while playing so the two don't drift. The receiver MUST move the cursor on its own between messages. A paused state MUST put the cursor at exactly its time. With `host` cursor control, the embed MUST NOT send playback state.

#### Scenario: The host's video plays

- **GIVEN** cursor control is `host`
- **WHEN** the host sends that it's playing at 1x from 12 seconds
- **THEN** the embed's widgets follow the cursor smoothly from 12 seconds
- **AND** they stay in step with the host's video while it plays

#### Scenario: Step a frame

- **GIVEN** the host's video is paused
- **WHEN** the host steps its video one frame forward and sends it's paused at 12.033 seconds
- **THEN** the cursor is at exactly 12.033 seconds

### Requirement: Extrapolate playback

The host package SHALL export a function that gives the cursor's time from a playback state and the current time, calculated the same way the embed moves its cursor, so hosts that draw their own cursor stay in step with it.

#### Scenario: Draw the host's own cursor

- **GIVEN** the embed sent that it's playing at 2x from 10 seconds
- **WHEN** the host asks for the time 1 second later
- **THEN** it gets 12 seconds

### Requirement: Keys inside the embed

While the embed has focus, it SHALL send the host every key it doesn't handle. With `host` cursor control, it MUST send playback and seek keys, such as Space, the arrow keys, J, K, and L, to the host instead of handling them.

#### Scenario: Play the host's video from inside the embed

- **GIVEN** cursor control is `host` and the user clicked a widget in the embed
- **WHEN** the user presses Space
- **THEN** the host gets the key and can play its video

### Requirement: Host sources

The host SHALL add, change, and remove the embed's sources, each with an ID the host chooses. A source MUST be given as a WPILOG, `.wpilogxz`, HOOT, or REVLOG file's bytes or a URL to download it from. Sources MUST be ordered as the host lists them, with the first one as the time base. The user MUST NOT be able to open, close, hide, or reorder sources inside an embed, or connect to a robot.

#### Scenario: Pass a log's bytes

- **GIVEN** a host that downloaded `qual12.wpilog` with its own sign-in
- **WHEN** it adds the log's bytes as a source
- **THEN** the embed shows `qual12.wpilog` without downloading it again

#### Scenario: Drop a log on an embed

- **WHEN** the user drops `qual13.wpilog` on an embed
- **THEN** the embed doesn't open it

### Requirement: Host source offsets

The host SHALL be able to give each source after the first a time offset in seconds, which MUST be used instead of lining it up automatically. A source without an offset MUST be lined up automatically, as in Studio (see the data-sources spec). The host MUST be able to change or clear an offset later.

#### Scenario: Line up a HOOT log the host already matched

- **GIVEN** the host knows `qual12-rio.hoot` starts 1.25 seconds after `qual12.wpilog`
- **WHEN** it adds the HOOT log with an offset of 1.25
- **THEN** the embed lines it up by exactly 1.25 seconds

### Requirement: Source events

The embed SHALL show each source's loading progress and errors as Studio does, and MUST also send them to the host as events: progress while a source loads, when it's loaded, and when it fails, with why.

#### Scenario: A damaged log

- **WHEN** the host adds a log the embed can't read
- **THEN** the embed shows why
- **AND** the host gets an error event for that source's ID

### Requirement: Dashboards option

The dashboards option SHALL be `single`, `predefined`, or `editable`, defaulting to `predefined`. With `single`, the embed MUST show exactly one of the host's dashboards, without a dashboard switcher. With `predefined`, the user MUST be able to switch between the host's dashboards but not change them. With `editable`, the user MUST be able to change, add, rename, and remove dashboards, and each change MUST be sent to the host with every dashboard.

#### Scenario: The same view for everyone

- **GIVEN** the dashboards option is `predefined`
- **WHEN** the user tries to drag a pane to another place
- **THEN** the dashboard doesn't change

#### Scenario: Inspect a read-only dashboard

- **GIVEN** the dashboards option is `single` or `predefined`
- **WHEN** the user opens a pane's context menu
- **THEN** the menu and pane toolbar MUST omit commands to edit or unlock the dashboard
- **AND** the user can still choose Show in entry browser for an available legend entry if the host enabled the browser

#### Scenario: Save a user's edits

- **GIVEN** the dashboards option is `editable`
- **WHEN** the user adds a graph to a dashboard
- **THEN** the host gets every dashboard, with the graph, so it can save them

### Requirement: Embed without dashboards

When the host hasn't given an embed any dashboards, the embed SHALL say so, and MUST only offer to create one when the dashboards option is `editable`. Opened on its own, outside a frame, the embed page SHALL say it's meant to be shown inside another website.

#### Scenario: Open the embed page in a tab

- **WHEN** the user opens `https://doglog.studio/embed` in a browser tab
- **THEN** it says it's meant to be shown inside another website
- **AND** it doesn't offer to create a dashboard

#### Scenario: Host with no dashboards yet

- **GIVEN** the dashboards option is `editable`
- **WHEN** the host connects without any dashboards
- **THEN** the embed offers to create a dashboard

### Requirement: Host dashboards

The host SHALL give the embed its dashboards as a list, each with an ID the host chooses, a name, whether it's locked, and a layout in the same form as agent commands' layouts (see the agent-control spec). Locked dashboards MUST behave in the embed as they do in Studio (see the dashboards spec). The host MUST be able to choose which dashboard is shown. Dashboards the user adds in `editable` mode MUST get IDs from the embed, sent to the host with them.

#### Scenario: Show another dashboard

- **GIVEN** the host gave dashboards with IDs `drive` and `intake`
- **WHEN** the host shows `intake`
- **THEN** the embed shows the `intake` dashboard

### Requirement: Passing dashboards back

When the host gives the dashboards the embed already has, such as the ones it just sent the host, the embed SHALL keep them as they are, including their undo history. Any other dashboards from the host MUST replace the embed's.

#### Scenario: Save and pass back edits

- **GIVEN** the dashboards option is `editable` and the user added a graph
- **WHEN** the host saves the dashboards it got and passes them back to the embed
- **THEN** nothing changes in the embed, and the user can still undo adding the graph

#### Scenario: Reset to the team's dashboards

- **GIVEN** the user changed a dashboard in `editable` mode
- **WHEN** the host passes its original dashboards
- **THEN** the embed shows the original dashboards

### Requirement: Dashboard switcher and entry browser

The host SHALL be able to show Studio's sidebar with only its dashboards, as a dashboard switcher, and the entry browser, each off by default. The switcher MUST NOT be shown with the `single` dashboards option. In `predefined` mode, the entry browser MUST still let users search and read entries.

#### Scenario: Turn on the entry browser

- **WHEN** the host turns on the entry browser
- **THEN** the embed shows the entry browser beside the dashboard, as Studio does

### Requirement: Host robots

The host SHALL be able to give the embed robot projects by name, each as its configuration and the 3D models it uses, as bytes or URLs. Robot widgets, field widgets, swerve widgets, and HOOT and REV device names MUST use them like robot projects in Studio. Users MUST NOT be able to add or edit robot projects inside an embed.

#### Scenario: Show the team's robot

- **GIVEN** the host gave a robot project named `Clone`
- **WHEN** a dashboard has a robot widget showing `Clone`
- **THEN** the widget shows the robot's 3D model

### Requirement: Display options

The host SHALL be able to set the embed's theme, theme color preset, theme color, high contrast, visualization colors, reduce motion, natural scrolling, and timeline markers (alerts, skipping idle time, and hub shifts), each behaving as the setting of the same name does (see the settings spec). It MUST also be able to set a team number, which the team's colors preset uses. Display options the host leaves out MUST follow the system or Studio's defaults.

#### Scenario: Team colors from a team number

- **WHEN** the host sets the team number to 581 and the theme color preset to team colors
- **THEN** the embed uses team 581's colors

### Requirement: Nothing kept in the embed

The embed SHALL NOT save dashboards, settings, sources, cursor times, or other state on the device, and MUST NOT use state Studio saved on the device. Everything it shows MUST come from the host.

#### Scenario: Reopen the host page

- **GIVEN** the user changed a dashboard in `editable` mode and the host didn't save it
- **WHEN** the user reopens the host's page
- **THEN** the embed shows the host's dashboards without the change

### Requirement: What embeds leave out

Embeds SHALL NOT include Cloud, robot sharing, live connections, the command palette, the Settings and robot editor pages, What's new, install prompts, or update toasts.

#### Scenario: Open the command palette

- **GIVEN** the embed has focus
- **WHEN** the user presses the command palette's shortcut
- **THEN** no command palette opens and the host gets the key

### Requirement: About in embeds

The dashboard switcher SHALL end with an About button that opens Studio's About dialog (see the platforms spec), so users can see which version the embed runs. In an embed, the dialog MUST NOT offer to check for or install updates, since the host decides when the embed updates.

#### Scenario: Check the embed's version

- **GIVEN** the dashboard switcher is shown
- **WHEN** the user selects About at the bottom of it
- **THEN** the About dialog shows Studio's version, without Check for updates

### Requirement: Unavailable widgets in embeds

Embeds SHALL NOT offer Notepad or Tuning. A dashboard from the host with either widget MUST be rejected with an explanation, like any other invalid layout.

#### Scenario: Pass a dashboard with a notepad

- **WHEN** the host passes a dashboard with a notepad pane
- **THEN** the command fails, asking the host to remove the widget

### Requirement: Videos in embeds

Video widgets in embeds SHALL play YouTube videos and video files the user picks or drops during the session. Video files MUST NOT be kept after the embed reloads. Run videos MUST NOT be offered.

#### Scenario: Reload with a video file

- **GIVEN** a video widget in an embed playing `qual12.mp4`
- **WHEN** the embed reloads
- **THEN** the widget offers to choose `qual12.mp4` again, keeping its sync

### Requirement: Narrow embeds

An embed SHALL use Studio's phone layout when it's narrow enough that Studio would in a browser window (see the app-shell spec).

#### Scenario: Narrow iframe

- **WHEN** the embed's iframe is 600 pixels wide
- **THEN** it shows one pane at a time, like Studio on a phone

### Requirement: Several embeds

Several embeds on one page SHALL each have their own sources, cursor, dashboards, and options.

#### Scenario: Two embeds

- **GIVEN** a page with two embeds showing the same log
- **WHEN** the cursor moves in one
- **THEN** the other's cursor doesn't move

### Requirement: Agents in embeds

An embed SHALL offer agent commands through the browser's agent only when the host lets its iframe register them (see the agent-control spec). It MUST only offer commands its options allow: reading entries, dashboards, and the timeline always, moving the cursor only with `shared` cursor control, and changing dashboards only in `editable` mode. It MUST NOT offer commands that change sources or settings. Agent changes MUST be sent to the host like the user's.

#### Scenario: Agent adds a graph

- **GIVEN** the host lets agents use the embed and the dashboards option is `editable`
- **WHEN** an agent adds a graph to the shown dashboard
- **THEN** the host gets every dashboard, with the graph

#### Scenario: Agent in a predefined embed

- **GIVEN** the dashboards option is `predefined`
- **WHEN** an agent lists the embed's commands
- **THEN** none of them change dashboards

### Requirement: Embed updates

Embeds SHALL only download the parts of Studio they use and work offline once they've loaded on the device, and MUST NOT switch to a newer version of Studio on their own while open. The embed MUST tell the host when a newer version is ready, and the host MUST be able to switch the embed to it. Updating Studio elsewhere MUST NOT reload an embed.

#### Scenario: New version during a review

- **GIVEN** an embed is open while a newer version of Studio is deployed
- **WHEN** the newer version finishes downloading
- **THEN** the embed keeps working on its version
- **AND** the host gets an event saying an update is ready

#### Scenario: Open offline

- **GIVEN** the host's page loaded an embed before
- **WHEN** the user opens the host's page with no internet connection, and the host's page loads
- **THEN** the embed loads

### Requirement: No entry values for the host

Like agent commands, host commands and events SHALL NOT return entry values or samples.

#### Scenario: Host wants the arm's current

- **WHEN** a host looks for a way to read `/Robot/Arm/Current` from the embed
- **THEN** there's none, the host reads the log itself

### Requirement: Error reports from embeds

Error reports and analytics from embeds SHALL say they came from an embed and the host's origin, and MUST NOT include the host page's path or query.

#### Scenario: Error in an embed

- **GIVEN** an embed on `https://review.example.com/runs/42`
- **WHEN** an uncaught error occurs
- **THEN** the report says it came from an embed on `https://review.example.com`
