# cloud-mcp Specification

## Purpose

Let AI agents work with a Cloud team's runs, files, Cloud dashboards, and Cloud robot projects through an MCP server that Cloud hosts, so an agent in a chat app or a team's own bot can use them without Studio open. Agents connect as a member or, when an admin allows it, as the team. Controlling a running Studio window is the agent-control spec's job. Cloud only offers what it can read, so teams with end-to-end encryption on get runs and files but not dashboards (see the team-secret spec).

## Requirements

### Requirement: Hosted MCP server

Cloud SHALL host one MCP server at a fixed URL that any MCP client supporting remote servers can add. It MUST use the agent-control spec's command names and dashboard layout format for every command both offer, so an agent that knows one knows the other, and MUST describe each command and its inputs well enough for an agent to use it without other documentation.

#### Scenario: Agent knows the desktop commands

- **GIVEN** an agent has built dashboards with the desktop MCP server
- **WHEN** it connects to the hosted MCP server
- **THEN** `dashboard_create` takes the same layout it already knows

### Requirement: Hosted command list

The hosted commands SHALL be these, each named `<resource>_<action>`:

- run: list, get, update, delete
- file: list, get, update, delete
- dashboard: list, get, create, update, delete, duplicate, combine
- pane: create, update, move, delete
- binding: create, update, delete
- robot: list, get, update, delete

They MUST act on the team's data in Cloud without a Studio window.

#### Scenario: Agent lists commands

- **GIVEN** an agent connected to a team with end-to-end encryption off
- **WHEN** it lists the available commands
- **THEN** it sees the run, file, dashboard, pane, binding, and robot commands

### Requirement: No window commands

Commands that need a Studio window or a log's entries, such as `entry_list`, `computed_check`, `source_update`, `timeline_update`, and `dashboard_capture`, SHALL NOT be offered.

#### Scenario: Agent looks for entries

- **GIVEN** an agent is connected to the hosted MCP server
- **WHEN** it lists the available commands
- **THEN** it doesn't see `entry_list` or `source_update`

### Requirement: Command results

Each command that returns something SHALL describe its result with an output schema, and return the result as structured content with the same JSON as compact text. A result MUST hold only the fields its schema lists, never what Cloud keeps only to sync Studio, such as the key Studio groups a run's files by. A command that returns nothing MUST return no content.

#### Scenario: Agent gets a run

- **GIVEN** an agent is connected to the hosted MCP server
- **WHEN** it calls `run_get`
- **THEN** the result matches `run_get`'s output schema
- **AND** it doesn't include the run's key

#### Scenario: Agent deletes a run

- **GIVEN** an agent is connected to the hosted MCP server
- **WHEN** it calls `run_delete`
- **THEN** the result succeeds with no content

### Requirement: Member connections

A member SHALL connect an agent by signing in to Cloud from the agent, with any sign-in method Studio offers, and choosing to use it just themselves. The agent MUST then be able to do what the member can do in Studio with the team's runs, files, Cloud dashboards, and Cloud robot projects, and its edits sync to the team as the member's own.

#### Scenario: Connect from a chat app

- **GIVEN** a member adds the hosted MCP server to their chat app
- **WHEN** they sign in with their passkey and choose Just me
- **THEN** the chat app's agent can list the team's runs

### Requirement: No team management

Connections SHALL NOT reach what manages the team: members, invites, admin rights, robot links, team defaults, the storage connection, end-to-end encryption, the API key, or deleting the team.

#### Scenario: Agent tries to remove a member

- **GIVEN** a member's agent is connected
- **WHEN** it looks for a way to remove a member
- **THEN** no command does that

### Requirement: Team connections

An admin SHALL be able to connect a team-wide agent, such as a team's chat bot, by choosing to share it with everyone on the team when signing in from it. A team connection MUST reach what a member connection reaches, and its edits MUST be made under its own name, the agent's client name and the team's name, not the admin's. Members who aren't admins MUST NOT be offered to share an agent with the team.

#### Scenario: Connect a team bot

- **GIVEN** a mentor is an admin of Team 581
- **WHEN** they connect the team's chat bot and choose to share it with everyone on the team
- **THEN** the bot can read and edit the team's Cloud dashboards
- **AND** its edits are made as the bot, not as the mentor

### Requirement: Team connections outlive their admin

A team connection SHALL keep working when the admin who made it leaves or is removed, and MUST only stop when an admin disconnects it or the team is deleted. Removing a member MUST offer, in the same dialog, to disconnect the team connections they made.

#### Scenario: Remove the admin who connected a bot

- **GIVEN** a mentor connected the team's chat bot as the team
- **WHEN** another admin removes the mentor
- **THEN** the dialog lists the bot with a choice to disconnect it too

#### Scenario: The admin who connected it leaves

- **GIVEN** a mentor connected the team's chat bot as the team
- **WHEN** another admin removes the mentor without disconnecting the bot
- **THEN** the bot keeps working

### Requirement: Connected agents on the Cloud page

The Cloud page SHALL list each member's own connected agents, and every admin MUST also see the team's connections. Each MUST show its client name, who connected it, and when it was last used, with a Disconnect button, and disconnecting MUST stop it right away.

#### Scenario: Disconnect an old agent

- **GIVEN** a member connected an agent they no longer use
- **WHEN** they click Disconnect next to it on the Cloud page
- **THEN** the agent's next command fails and asks it to sign in again

### Requirement: Member connections end with membership

A member connection SHALL last until it's disconnected or the member leaves or is removed. The team MUST NOT have a setting that turns the hosted MCP server off, since it reaches nothing members can't already reach.

#### Scenario: A member is removed

- **GIVEN** a member connected their chat app's agent
- **WHEN** an admin removes the member
- **THEN** the agent's next command fails

### Requirement: No API key

The hosted MCP server SHALL NOT accept the team's API key (see the cloud-api spec), and agents MUST connect as a member or as the team instead.

#### Scenario: Tool tries the API key

- **WHEN** a tool calls the hosted MCP server with the key from `.doglog/api-key`
- **THEN** Cloud refuses and says to connect by signing in

### Requirement: End-to-end encryption

With end-to-end encryption on, the hosted MCP server SHALL offer only the run and file commands, without download links, rather than offering commands that would fail. Cloud MUST NOT accept the team secret from an agent. When an admin turns end-to-end encryption on or off, connected agents MUST get the new command list.

#### Scenario: Encrypted team

- **GIVEN** a team with end-to-end encryption on
- **WHEN** a member's agent lists the available commands
- **THEN** it sees run and file commands, but no dashboard, pane, binding, or robot commands

#### Scenario: An admin turns encryption on

- **GIVEN** a member's agent is connected to a team with end-to-end encryption off
- **WHEN** an admin turns end-to-end encryption on
- **THEN** the agent's command list no longer has the dashboard, pane, binding, or robot commands

### Requirement: Agent instructions for the connection

The server's instructions SHALL say what the agent can reach for its connection: whether it's connected as a member or as the team, whether end-to-end encryption is on and that Studio's own agent access (see the agent-control spec) works with dashboards then, and whether download links are available. They MUST say that the agent reads values by downloading a log and reading it with wpilog-parser, since no command returns them.

#### Scenario: Agent connects to an encrypted team

- **GIVEN** a team with end-to-end encryption on
- **WHEN** an agent connects
- **THEN** its instructions say the team's dashboards are encrypted and to use Studio's own agent access to edit them

### Requirement: Runs and files

The run and file commands SHALL follow the cloud-api spec's rules for runs and files: they list files a page of at most 500 at a time with the runs they're in, refuse fields they don't know, naming them, and removing a run or file only removes it from Cloud. `run_list` MUST offer the runs table's search and filters (see the log-storage spec), and list runs newest first.

#### Scenario: Find a match

- **WHEN** an agent calls `run_list` searching for `CAPH Q18`
- **THEN** it gets that run with its files and details

### Requirement: Download links

For teams with S3-compatible storage and end-to-end encryption off, `file_get` SHALL include a link that downloads that one file from the team's storage and stops working an hour after it's made. Cloud MUST sign the link with the team's storage credentials, so the agent downloads the file straight from storage and Cloud still never receives what's in it. The link MUST NOT allow changing anything in storage.

#### Scenario: Analyze a match

- **GIVEN** a team with R2 storage and end-to-end encryption off
- **WHEN** an agent calls `file_get` on the log in CAPH Q18
- **THEN** it gets a link it can download the log from and read with wpilog-parser

### Requirement: Explain download links

When there's no download link, because the storage is SFTP or end-to-end encryption is on, `file_get` SHALL say why. The instructions MUST warn that anyone with a link can download the file until it expires.

#### Scenario: SFTP storage

- **GIVEN** a team with SFTP storage
- **WHEN** an agent calls `file_get` on a log
- **THEN** it gets the file's details and a reason there's no download link

### Requirement: Cloud dashboards

The dashboard, pane, and binding commands SHALL edit the team's Cloud dashboards directly in Cloud, and the changes MUST reach members' Studio like any member's edits, including rules for locked dashboards (see the agent-control spec). `dashboard_update` MUST be able to move a dashboard between the team's folders, but MUST NOT stop sharing it, since Make private keeps a copy on a device and an agent has none.

#### Scenario: Agent edits a locked dashboard

- **GIVEN** the team's "Arm tuning" dashboard is locked
- **WHEN** an agent calls `pane_create` on it
- **THEN** no pane is added, and the error says how to unlock it

### Requirement: Create and delete Cloud dashboards

`dashboard_create` SHALL add the new dashboard to the top of the team's Shared section. `dashboard_delete` MUST close it for the whole team, as a member closing it does, so any member can bring it back with Reopen closed dashboard.

#### Scenario: Agent builds a dashboard for the team

- **GIVEN** a member's agent is connected
- **WHEN** it calls `dashboard_create` with a field widget beside a swerve widget
- **THEN** every member sees the new dashboard at the top of Shared

#### Scenario: Agent deletes a dashboard

- **GIVEN** an agent deleted the team's "Arm tuning" dashboard
- **WHEN** a member reopens closed dashboards
- **THEN** "Arm tuning" comes back for the whole team

### Requirement: Bindings without a log

Since Cloud doesn't know a log's entries, binding commands SHALL accept any entry name, and a role left unset MUST stay unset until a member's Studio opens the dashboard with a source that has the entry, which infers it as it would for the user. `dashboard_get` MUST say its bindings weren't checked against a log, instead of reporting entries as missing.

#### Scenario: Bind a pose without a role

- **GIVEN** an agent binds `/Robot/Pose` to a field widget without a role
- **WHEN** a member opens the dashboard with a log that has `/Robot/Pose`
- **THEN** the binding's role is inferred, as when the user drops it on the widget

### Requirement: Cloud robot projects

The robot commands SHALL list, read, change, and remove the team's Cloud robot projects' configs (see the cloud-robot-projects spec). Since Cloud doesn't read or write the team's storage, `robot_delete` MUST remove the project from Cloud and leave its models in the storage's files.

#### Scenario: Remove a robot

- **WHEN** an agent removes the team's "2026 Robot" Cloud project
- **THEN** members' devices forget it, and its models stay in the team's storage

### Requirement: Agents aren't in presence

Connected agents SHALL NOT appear in presence (see the shared-dashboards spec), since they have no windows. Their edits MUST appear in members' Studio like a teammate's.

#### Scenario: Agent edits an open dashboard

- **GIVEN** a member has the team's "Drivetrain" dashboard open
- **WHEN** an agent adds a graph to it
- **THEN** the graph appears without an avatar for the agent

### Requirement: Deprecate before removing

The hosted MCP server SHALL always run the latest commands, without versions. Before a command, input, or result field is removed or changed incompatibly, it MUST keep working for at least 7 days, with a description starting with "Deprecated:" that names its replacement, and a warning saying the same in every call's result, so clients that cache the command list have time to update.

#### Scenario: A command is renamed

- **GIVEN** an agent's client cached the command list yesterday
- **WHEN** it calls a command that was deprecated today
- **THEN** the command works and its result warns that it's deprecated and names the replacement

### Requirement: Add the hosted server to agents

The agents section of Settings SHALL show the hosted MCP server's URL and buttons that add it to agents with an install link or command, but only to members signed in to a Cloud team. The desktop app MUST show it beside the `doglog mcp` setup (see the agent-control spec), and the web app MUST show it alone.

#### Scenario: Add it from the web app

- **GIVEN** a member signed in to the web app
- **WHEN** they open Settings
- **THEN** they can copy the hosted MCP server's URL

#### Scenario: Not signed in

- **GIVEN** a user who isn't signed in to Cloud
- **WHEN** they open Settings
- **THEN** Settings doesn't show the hosted MCP server
