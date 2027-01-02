# agent-control Specification

## Purpose

Let AI agents help with anything a person does in a running Studio: build dashboards, open logs and runs, tune the robot, manage robot projects, and work with the user's Cloud team. Agents see what's in a data source and how dashboards look, but never get its values as data, except tunables: analyzing data is the job of wpilog-parser and its skill, not Studio. Agents work with a Cloud team without Studio open through Cloud's hosted MCP server instead (see the cloud-mcp spec), which offers the same Cloud commands.

## Requirements

### Requirement: Agent commands

Studio SHALL offer agents one set of commands, named `<resource>_<action>`, through WebMCP in the web app, an MCP server on desktop, and the `doglog` terminal command. Every surface MUST offer the same commands, except those a platform can't support. Each command MUST describe itself and its inputs well enough for an agent to use it without other documentation.

#### Scenario: Agent lists commands

- **GIVEN** an agent is connected to Studio
- **WHEN** it lists the available commands
- **THEN** it sees each command with a description and the inputs it takes

### Requirement: Command list

The agent commands SHALL be these, each named `<resource>_<action>`, ex. `pane_delete`:

- window: list, update
- dashboard: list, get, create, update, delete, duplicate, combine, capture, record
- pane: create, update, move, delete
- binding: create, update, delete
- entry: list
- computed: list, check, set, delete
- source: get, update, delete, export
- relay: list
- timeline: get, update
- settings: get, update
- tunable: list, update
- robot: list, get, create, update, delete

#### Scenario: Consistent names

- **WHEN** an agent looks for how to remove a pane
- **THEN** it finds `pane_delete`, named like every other command that removes something

### Requirement: No entry values

Commands SHALL NOT return entry values or samples, except the few preview values `computed_check` and `computed_set` return so an agent can tell whether a formula does what it meant, and the tunables' current values (see tuning). Studio's agent instructions MUST point agents to wpilog-parser for anything that needs values.

#### Scenario: Agent wants to know when the arm stalled

- **GIVEN** an agent is connected to Studio
- **WHEN** it needs to find when `/Robot/Arm/Current` spiked
- **THEN** no command returns that entry's values
- **AND** Studio's instructions tell it to read the log with wpilog-parser instead

### Requirement: Command results

Every command SHALL return a one- or two-sentence summary of what it did, ex. "Created Team 581, with you as its admin." A command that returns something MUST describe its result with an output schema and return it after the summary, holding only the fields the schema lists: as compact JSON text and structured content over MCP and WebMCP, and as readable text in the terminal. A command that returns nothing MUST return only the summary. Summaries MUST NOT include secrets.

#### Scenario: Agent creates a dashboard

- **WHEN** an agent calls `dashboard_create` through the doglog MCP server
- **THEN** the result starts with a sentence naming the dashboard, followed by the dashboard like `dashboard_get` returns it

#### Scenario: Agent deletes a pane

- **WHEN** an agent calls `pane_delete`
- **THEN** the result is only a sentence saying the pane was deleted

### Requirement: Cloud commands in Studio

Studio SHALL offer the hosted MCP server's account, team, member, invite, storage, run, file, and robot commands with the same names and schemas, run as the account signed in to Studio. They MUST fail and say why when Studio isn't signed in or the account can't do that, rather than being hidden. Studio MUST refuse to send Cloud an input that holds a team secret.

#### Scenario: Not signed in

- **GIVEN** Studio isn't signed in to Cloud
- **WHEN** an agent calls `run_list`
- **THEN** it fails and says to sign in to Cloud in Studio

### Requirement: Team secrets with Cloud commands

`member_create` SHALL take the whole invite link and keep its team secret on the device, as opening the link does, without sending the secret to Cloud. With end-to-end encryption on, `invite_get` and `invite_create` MUST show the invite link on the Cloud page and tell the agent they did, instead of returning it.

#### Scenario: Join from a whole invite link

- **GIVEN** an invite link to a team with end-to-end encryption on
- **WHEN** an agent calls `member_create` with the whole link through Studio
- **THEN** the account joins the team, and this device can read the team's dashboards

### Requirement: Storage with Cloud commands

`storage_get` SHALL read an encrypted team's connection on a device with the team secret, never returning its secrets. `storage_update` MUST preserve read-only access and run the same checks as storage settings. If a check fails, Studio MUST still save the connection and return a warning. Studio MUST encrypt the connection when the team uses end-to-end encryption. On desktop, `file_get` MUST download the file from the team's storage and save it, with any kind of storage.

#### Scenario: Keys that can't write

- **GIVEN** an admin's agent is connected to Studio
- **WHEN** it calls `storage_update` with keys that can only read the bucket
- **THEN** nothing is saved, and the error says Studio couldn't write a test file

### Requirement: Robot projects

The robot commands SHALL cover the team's Cloud robot projects and the projects added on the device, saying which each is (see the cloud-robot-projects spec). On desktop, `robot_create` MUST add a project folder by its path. `robot_get` MUST read a device project's folder again, so changes to its files show right away, and report what keeps its config from drawing its robots.

#### Scenario: Fix a robot config

- **GIVEN** a device project whose `doglog.jsonc` names a model that isn't in its folder
- **WHEN** an agent fixes the file and calls `robot_get`
- **THEN** it gets the project with no problems, and 3D widgets draw the robot with the fix

### Requirement: Change robot projects

`robot_update` SHALL change a Cloud project's config, or share a device project with the team or upload it again, like Settings does. Agents MUST edit a device project's config as a file instead. `robot_delete` MUST remove a Cloud project from Cloud or forget a device project, without deleting any files.

#### Scenario: Share a device project

- **GIVEN** a robot project added on the desktop app
- **WHEN** an agent calls `robot_update` on it with `shared` set
- **THEN** every member's Studio draws its robots, as when the user shares it from Settings

### Requirement: Remote sources

`relay_list` SHALL return the current team's linked robot IDs, names and availability. `source_update` SHALL use Relay only with an explicit `relayId` from that list. It MUST reject disabled or inaccessible links and reject combinations with a log source.

#### Scenario: Wait for a teammate

- **WHEN** an agent selects an offline robot with `relayId`
- **THEN** Studio returns the source state without waiting for a teammate to connect
- **AND** the agent can check progress with `source_get`

### Requirement: List tunables

`tunable_list` SHALL list the tunables the live session has, as the Tuning widget finds them, with each one's type, current value, the value in the robot's code, and whether the robot accepts changes. It MUST fail and say why without a live connection.

#### Scenario: Read the elevator's constants

- **GIVEN** Studio is connected to a robot that publishes `/Tunables/Elevator/kP`
- **WHEN** an agent calls `tunable_list`
- **THEN** it gets `/Tunables/Elevator/kP` with its current value

### Requirement: Change tunables

`tunable_update` SHALL send its values to the robot together right away, as Apply does, even while the robot is enabled, and return each value with the one it replaced. Over Relay, `tunable_list` MUST report every tunable as read-only. `tunable_update` MUST change nothing and say why over Relay, without a live connection, or when a value is for an unknown tunable, one the robot doesn't accept changes to, or the wrong type.

#### Scenario: Tune a PID constant

- **GIVEN** Studio is connected to a robot that publishes `/Tunables/Elevator/kP`
- **WHEN** an agent calls `tunable_update` with `/Tunables/Elevator/kP` set to 0.5
- **THEN** the robot uses 0.5, and the result says it replaced the earlier value

### Requirement: Agent edits are user edits

Changes made by an agent SHALL behave exactly like the same change made by the user in the window it targets: they persist, sync to other windows and to peers of shared dashboards, and can be undone with Undo in that window.

#### Scenario: Undo an agent's change

- **GIVEN** an agent added a pane to the dashboard the user is looking at
- **WHEN** the user presses ⌘Z in that window
- **THEN** the pane is removed

#### Scenario: Agent edits a shared dashboard

- **GIVEN** a dashboard is shared on the robot
- **WHEN** an agent adds a widget to it
- **THEN** other peers see the widget, as if the user had added it

### Requirement: Commands finish before returning

A command SHALL return once its effect is complete, ex. once a log is fully opened or a live connection is made or has failed. Studio MUST NOT time out commands itself.

#### Scenario: Open a large log

- **GIVEN** an agent opens a large log with `source_update`
- **WHEN** the command returns
- **THEN** `entry_list` lists every entry in the log

### Requirement: Entry catalog

`entry_list` SHALL list the visible sources' entries with each entry's name, type, kind, and metadata. It MUST accept an optional entry name filter and an optional kind filter, and return every match without pagination.

#### Scenario: Find pose entries

- **GIVEN** the visible sources have 2,000 entries
- **WHEN** an agent calls `entry_list` filtered to entries whose name contains `Pose`
- **THEN** it gets every matching entry's name, type, kind, and metadata

#### Scenario: Search the catalog in a terminal

- **WHEN** an agent runs `doglog entry list --json-output`
- **THEN** it gets the whole catalog as JSON it can filter with tools like `jq`

### Requirement: Read a dashboard

`dashboard_get` SHALL return a dashboard's name, whether it's locked, layout, panes, widgets, options, and bindings, with the IDs other commands use to target them. It MUST also report problems that would stop a widget from showing what the agent intended: a bound entry missing from every visible source, a role that couldn't be inferred, or an entry type the widget doesn't accept.

#### Scenario: Entry missing from the source

- **GIVEN** a field widget is bound to `/Robot/Pose`
- **AND** no visible source has a `/Robot/Pose` entry
- **WHEN** an agent calls `dashboard_get`
- **THEN** that binding is reported as missing from the source

### Requirement: Create a dashboard from a layout

`dashboard_create` SHALL create a dashboard, optionally from a full layout of panes, widgets, options, and bindings given in one call. The layout input MUST NOT include IDs; Studio MUST assign them and return the created dashboard as `dashboard_get` would. An invalid layout MUST be rejected with an explanation and create nothing.

#### Scenario: Build a whole dashboard at once

- **WHEN** an agent calls `dashboard_create` with a layout of a field widget beside a swerve widget
- **THEN** the dashboard is added to the top of the dashboard list with both widgets
- **AND** the response includes the new dashboard's pane and binding IDs

#### Scenario: Too many panes in a row

- **WHEN** an agent calls `dashboard_create` with five panes side by side
- **THEN** nothing is created
- **AND** the error says how many panes fit along one direction

### Requirement: Edit dashboards

Agents SHALL be able to rename, lock or unlock, share or stop sharing, duplicate, combine, and delete dashboards. `dashboard_delete` MUST close the dashboard exactly as the user would, so it can be reopened. Commands MUST reject the same edits to a locked dashboard that the user can't make (see the dashboards spec), changing nothing, with an error saying the dashboard is locked and how to unlock it.

#### Scenario: Agent edits a locked dashboard

- **GIVEN** the "Arm tuning" dashboard is locked
- **WHEN** an agent calls `pane_create` on it
- **THEN** no pane is added
- **AND** the error says the dashboard is locked and that `dashboard_update` can unlock it

#### Scenario: Agent deletes a dashboard

- **GIVEN** an agent deleted the "Arm tuning" dashboard
- **WHEN** the user reopens closed dashboards
- **THEN** "Arm tuning" comes back

### Requirement: Edit computed entries

Agents SHALL be able to list, check, set, and delete the computed entries a dashboard defines. `computed_check` MUST check a formula without saving it, returning each problem with a code, a message, and where it is in the formula, and for each visible source the entries its paths resolve to, its result type and unit, and its preview values.

#### Scenario: Agent fixes a formula#### Scenario: Agent fixes a formula

- **GIVEN** an agent checks `/Arm/Inches` with formula `Arm.Position + Gyro.Yaw`
- **WHEN** `Arm.Position` is in meters and `Gyro.Yaw` in degrees
- **THEN** it gets a `unit` problem at `Arm.Position + Gyro.Yaw` saying the units don't combine
- **AND** nothing is saved

### Requirement: Save computed entries

`computed_set` SHALL refuse a formula that doesn't parse or check, with the same problems as `computed_check`, and MUST save one whose inputs are only missing from some sources, with warnings naming them.

#### Scenario: Input missing from one log

- **GIVEN** two visible logs, only one of which has `/Intake/Current`
- **WHEN** an agent sets a computed entry using `Intake.Current`
- **THEN** it's saved, with a warning naming the log that doesn't have it

### Requirement: Capture dashboard images

`dashboard_capture` SHALL save a PNG of a dashboard, or one of its panes, that matches what Copy image puts on the clipboard. It MUST save to the absolute path it's given, or to a new file in the temporary folder, and return the file's path rather than the image itself. Like Copy image, it MUST show the dashboard and wait for its visible widgets to finish loading. It MUST restore a minimized window rather than wait for the user to.

#### Scenario: Check a dashboard the agent built

- **GIVEN** an agent created a dashboard with a graph beside a field widget
- **WHEN** it calls `dashboard_capture` without a path
- **THEN** it gets the path of a PNG in the temporary folder showing both widgets and the timeline

#### Scenario: Capture one widget

- **WHEN** an agent runs `doglog dashboard capture --dashboard-id <id> --pane-id <id> --path /tmp/graph.png`
- **THEN** `/tmp/graph.png` shows only that pane, as Copy image in its pane menu would

#### Scenario: Window is minimized

- **GIVEN** the Studio window is minimized
- **WHEN** an agent calls `dashboard_capture`
- **THEN** the window is restored and the image is saved

### Requirement: Save dashboard videos

`dashboard_record` SHALL save an MP4 of a dashboard from a start time to an end time, the same video video export mode saves. Times MUST be in seconds on the time base's clock, kept within the range of the visible sources. It MUST save to the absolute path it's given, or a new file in the temporary folder, and return the file's path. While saving, the window MUST show video export mode with its progress, where the user can cancel, then return to how it was.

#### Scenario: Share a moment from a match

- **GIVEN** an agent found with wpilog-parser that the robot browned out at 92.4 s
- **WHEN** it runs `doglog dashboard record --dashboard-id <id> --start 88 --end 96`
- **THEN** it gets the path of an eight-second MP4 in the temporary folder showing the dashboard and timeline from 88 s to 96 s
- **AND** the window's playhead and playback are as they were before

#### Scenario: User cancels the video

- **GIVEN** an agent is saving a video with `dashboard_record`
- **WHEN** the user cancels it in the video export bar
- **THEN** no file is left where the video was being saved
- **AND** the command fails and says it was canceled

#### Scenario: Window already in video export mode

- **GIVEN** the user has video export mode open
- **WHEN** an agent calls `dashboard_record`
- **THEN** the command fails and says why, without changing the user's range

### Requirement: Edit panes and widgets

Agents SHALL be able to split a pane to add one, move and delete panes, and set a pane's widget type, widget options, and size. When `pane_create` isn't given a direction, it MUST pick the same direction Studio picks when the user adds a widget to that pane. Edits Studio wouldn't allow the user to make MUST be rejected with an explanation.

#### Scenario: Split without a direction

- **GIVEN** a pane that's much wider than it is tall
- **WHEN** an agent calls `pane_create` on it without a direction
- **THEN** the new pane is placed beside it, as when the user adds a widget there

#### Scenario: Pane can't split further

- **GIVEN** a row already has the most panes that fit along one direction
- **WHEN** an agent tries to split one of them along that row
- **THEN** the command fails and says why

### Requirement: Edit bindings

Agents SHALL be able to bind entries to a widget by entry name, and set each binding's role, color, hidden state, connections, and on the field, its Robot and whether it's a ghost. Entries MUST be bound even when they're missing from every visible source, as the user can. A role left unset MUST be inferred as it is for the user.

#### Scenario: Bind a pose with an inferred role

- **GIVEN** a field widget
- **WHEN** an agent binds `/Robot/Pose` to it without a role
- **THEN** the binding's role is inferred from the entry, as when the user drops it on the widget

### Requirement: Source and timeline

Agents SHALL be able to list the window's sources in order with whether each is visible, connect to a robot, open a Cloud run's logs from the team's storage, and close a source. On desktop they MUST also be able to open a log by its file path. Agents SHALL be able to read and move the timeline cursor, but not control playback. Times MUST be in seconds on the time base's own clock, the same timestamps wpilog-parser reads from it.

#### Scenario: Show the user a moment

- **GIVEN** an agent found with wpilog-parser that the robot browned out at 92.4 s
- **WHEN** it moves the timeline cursor to 92.4 s
- **THEN** the user's dashboards show that moment

### Requirement: Export live data

`source_export` SHALL save a copy of the live session's recording, the same file Save uncompressed WPILOG saves, whether or not the live session is visible. It MUST save to the absolute path it's given, or to a new file in the temporary folder, and return the file's path. It MUST fail and say why when there's no live session with data.

#### Scenario: Analyze a practice session

- **GIVEN** the user has been connected to the robot during practice
- **WHEN** an agent runs `doglog source export`
- **THEN** it gets the path of a WPILOG file in the temporary folder that it can read with wpilog-parser

#### Scenario: No live session

- **GIVEN** only a log is open
- **WHEN** an agent calls `source_export`
- **THEN** the command fails and says there's no live session to export

### Requirement: Settings

Agents SHALL be able to read and change every setting on the Settings page.

#### Scenario: Change the theme

- **WHEN** an agent sets the theme to dark
- **THEN** Studio switches to the dark theme, as if the user had changed it

### Requirement: Out of scope for agents

Agents SHALL NOT be able to read or write notepad text, control playback, use the Robot editor, control log sync, or change files in the team's storage. Agents can add notepad panes, which then show the dashboard's notes. The Cloud commands leave out what the cloud-mcp spec does, ex. signing in and end-to-end encryption.

#### Scenario: Add a notepad

- **WHEN** an agent adds a notepad pane
- **THEN** the pane shows the same notes as the other notepads on that dashboard

### Requirement: Platform-specific commands

A command that can't work on the current platform SHALL NOT be offered there, rather than being offered and failing. In the web app this means no window commands or `window` input, no `dashboard_capture`, `dashboard_record`, `source_export`, or `robot_create`, no opening logs by file path, and `file_get` returns a download link like the hosted MCP server instead of saving the file. On desktop platforms without capture support, it means no `dashboard_capture` or `dashboard_record`.

#### Scenario: Web app

- **GIVEN** an agent is connected to the web app through WebMCP
- **WHEN** it lists the available commands
- **THEN** there are no window commands, `dashboard_capture`, `dashboard_record`, or `source_export`
- **AND** `source_update` can connect to a robot or open a log from a URL, but not open a file path

#### Scenario: Open a log from a URL with an agent

- **GIVEN** an agent is connected to Studio
- **WHEN** it calls `source_update` with `url` set to `https://example.com/match.wpilog`
- **THEN** Studio downloads and opens that log and returns once it is loaded

### Requirement: WebMCP in the web app

The web app SHALL offer its commands through WebMCP in browsers that support it, for that tab only. Browsers without WebMCP get no agent access.

#### Scenario: Browser agent builds a dashboard

- **GIVEN** the user has the web app open in a browser that supports WebMCP
- **WHEN** the browser's agent asks Studio to add a console widget
- **THEN** the console appears in that tab

### Requirement: Desktop MCP server

The `doglog mcp` command SHALL run an MCP server over stdio that controls every open Studio window on the computer. Agent control MUST always be on, with no setting to turn it off. Only the user's own account MUST be able to reach a Studio window this way, and Studio MUST NOT listen on the network. Listing commands MUST work without Studio open. When a command needs a window and none is open, the server MUST open one and run the command once it's ready.

#### Scenario: Studio isn't open

- **GIVEN** no Studio window is open
- **WHEN** an agent calls `dashboard_create`
- **THEN** Studio opens and shows the new dashboard

#### Scenario: Another user on the same computer

- **GIVEN** two OS users are logged in to one computer
- **WHEN** one of them runs `doglog mcp`
- **THEN** it can only reach their own Studio windows

### Requirement: Target a window

On desktop, every command that acts on a window SHALL take an optional window ID, defaulting to the most recently focused window. `window_list` MUST list each window's ID, when it was last focused, which dashboard it shows, its sources, and whether it's focused. `window_update` MUST be able to show a dashboard in a window and bring it to the front.

#### Scenario: Several windows open

- **GIVEN** two Studio windows are open, and the user last used the one showing `match_q42.wpilog`
- **WHEN** an agent calls `source_get` without a window ID
- **THEN** it gets that window's sources

#### Scenario: Agent picks a window

- **GIVEN** the user tells the agent to use "the window with the Drivetrain dashboard"
- **WHEN** the agent calls `window_list`
- **THEN** it can match the window by the dashboard it shows

### Requirement: Version compatibility

Studio SHALL track an agent API version that changes only when commands change incompatibly. When a window's API version differs from the running MCP server's, commands to that window MUST fail with an error telling the user to restart the doglog MCP server. Matching versions MUST keep working across Studio updates.

#### Scenario: Studio updated with a new API version

- **GIVEN** an agent's `doglog mcp` server started before Studio updated to a new API version
- **WHEN** the agent calls a command
- **THEN** it fails and says to restart the doglog MCP server

#### Scenario: Studio updated with the same API version

- **GIVEN** an agent's `doglog mcp` server started before Studio updated without changing the API version
- **WHEN** the agent calls a command
- **THEN** it works

### Requirement: Terminal commands

The `doglog` command SHALL offer every agent command as `doglog <resource> <action>`, ex. `doglog pane create`. Top-level inputs MUST be flags, and nested inputs MUST be given with `--json`, as JSON inline, from a file with `@path`, or from standard input with `-`. Output MUST be readable text by default and the command's JSON result with `--json-output`. Commands MUST target windows the same way the MCP server does, and help MUST work without Studio open.

#### Scenario: Create a dashboard from a file

- **GIVEN** `layout.json` describes a dashboard layout
- **WHEN** an agent runs `doglog dashboard create --json @layout.json`
- **THEN** Studio shows the new dashboard

#### Scenario: Help without Studio open

- **GIVEN** no Studio window is open
- **WHEN** the user runs `doglog --help`
- **THEN** it lists the commands without opening Studio

### Requirement: Agent instructions

Studio SHALL give agents short instructions as the MCP server's instructions, which are also the description in `doglog --help`. They MUST explain what agents can do with Studio, how dashboards are structured, and that wpilog-parser is for analyzing data.

#### Scenario: Agent connects

- **WHEN** an agent connects to the doglog MCP server
- **THEN** it receives the same instructions `doglog --help` shows

### Requirement: Add Studio to agents

`doglog mcp install` and buttons in the System section of Settings SHALL add the doglog MCP server to the coding agents installed on the user's computer, using each agent's own command or install link. The config MUST run `doglog` by its absolute path, since agents opened from the desktop may not have it in their PATH.

#### Scenario: Add to Claude Code

- **GIVEN** Claude Code is installed
- **WHEN** the user runs `doglog mcp install`
- **THEN** Claude Code can use the doglog MCP server

#### Scenario: Add to an agent from Settings

- **GIVEN** the `doglog` command and Codex are installed
- **WHEN** the user clicks Add to Codex in Settings
- **THEN** Codex can use the doglog MCP server

### Requirement: MCP config in Settings

On web and desktop, Settings SHALL have an AI agents setting that shows one way to connect at a time: CLI for the `doglog` command, Local MCP for Studio's MCP server, and Remote MCP for the hosted MCP server (see the cloud-mcp spec). Studio's MCP server MUST show the agent buttons and the MCP server config so the user can add it to other agents by hand. Until the `doglog` command is installed for that copy of Studio, the first two MUST say to install it instead.

#### Scenario: Agent without an installer

- **GIVEN** an agent that has no command or link to add MCP servers
- **WHEN** the user opens Settings
- **THEN** they can copy the MCP server config to add it themselves

### Requirement: Agent setup in the web app

In the web app, the AI agents setting SHALL start on Remote MCP, and CLI and Local MCP MUST say they need the desktop app and offer to download it, except on phones and tablets. WebMCP needs no setting.

#### Scenario: Settings in the web app

- **GIVEN** a user in the web app on a computer
- **WHEN** they choose Local MCP under AI agents in Settings
- **THEN** it says Studio's MCP server needs the desktop app, with a button to download it

### Requirement: Extension commands for agents

Studio SHALL offer `extension_command_list`, `extension_command_variations` and `extension_command_run` on web and desktop. Only active extensions' commands that explicitly enable agent access SHALL be available. Studio MUST check availability again when running a command. Arguments and results MUST be JSON values.

#### Scenario: Extension changes after discovery

- **GIVEN** an agent listed an extension command
- **WHEN** the active extension no longer exposes that command
- **THEN** Studio rejects the invocation without starting its handler
