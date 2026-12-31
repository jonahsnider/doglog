# cloud-mcp Specification

## Purpose

Let AI agents help with whatever a person does in DogLog Cloud, through an MCP server that Cloud hosts, so an agent in a chat app or a team's own bot can work without Studio open: the account and its team, members, invites, storage connection, runs, files, Cloud dashboards, and Cloud robot projects. Agents connect as the user's account or, when an admin allows it, as the team. Controlling a running Studio window is the agent-control spec's job, and Studio offers these same commands to its own agents. Cloud only offers what it can read, so teams with end-to-end encryption on don't get dashboards or robot projects (see the team-secret spec).

## Requirements

### Requirement: Hosted MCP server

Cloud SHALL host one MCP server at a fixed URL that any MCP client supporting remote servers can add. It MUST use the agent-control spec's command names and dashboard layout format for every command both offer, so an agent that knows one knows the other, and MUST describe each command and its inputs well enough for an agent to use it without other documentation.

#### Scenario: Discover Cloud before signing in

- **WHEN** a client fetches `/.well-known/ai-catalog.json` from `doglog.dev`, `doglog.studio` or `api.doglog.studio`
- **THEN** the catalog links to the public MCP server card at `https://api.doglog.studio/mcp/server-card`
- **AND** the card identifies the Cloud endpoint, transport and supported protocol versions without listing tools

#### Scenario: Agent knows the desktop commands

- **GIVEN** an agent has built dashboards with the desktop MCP server
- **WHEN** it connects to the hosted MCP server
- **THEN** `dashboard_create` takes the same layout it already knows

### Requirement: Hosted command list

The hosted commands SHALL be these, each named `<resource>_<action>`:

- account: get, update
- team: get, create, update
- member: list, create, update, delete
- invite: get, create, delete
- storage: get, update, delete
- agent: list, delete
- run: list, get, update, delete
- file: list, get, update, delete
- dashboard: list, get, create, update, delete, duplicate, combine
- pane: create, update, move, delete
- binding: create, update, delete
- robot: list, get, update, delete

#### Scenario: Agent lists commands

- **GIVEN** an admin's agent connected to a team with end-to-end encryption off
- **WHEN** it lists the available commands
- **THEN** it sees the account, team, member, invite, storage, run, file, dashboard, pane, binding, and robot commands

### Requirement: No window commands

Commands that need a Studio window or a log's entries, such as `entry_list`, `computed_check`, `source_update`, `timeline_update`, and `dashboard_capture`, SHALL NOT be offered.

#### Scenario: Agent looks for entries

- **GIVEN** an agent is connected to the hosted MCP server
- **WHEN** it lists the available commands
- **THEN** it doesn't see `entry_list` or `source_update`

### Requirement: Command results

Every command SHALL return a one- or two-sentence summary of what it did as text, like Studio's (see the agent-control spec). A command that returns something MUST describe its result with an output schema and return it after the summary as compact JSON text and structured content, holding only the fields its schema lists, never what Cloud keeps only to sync Studio, such as a run's key. A command that returns nothing MUST return only the summary.

#### Scenario: Agent gets a run

- **GIVEN** an agent is connected to the hosted MCP server
- **WHEN** it calls `run_get`
- **THEN** the result starts with a sentence like "CAPH Q17 has 2 files."
- **AND** its structured content matches `run_get`'s output schema, without the run's key

#### Scenario: Agent deletes a run

- **GIVEN** an agent is connected to the hosted MCP server
- **WHEN** it calls `run_delete`
- **THEN** the result is only the sentence "Removed the run from Cloud."

### Requirement: Account connections

Anyone signed in to Cloud SHALL connect an agent by signing in from the agent, with any sign-in method Studio offers, whether or not they're on a team. The agent MUST act as their account on whatever team it's on at each call, so it can do what they can do in Studio with their role, and its edits sync to the team as theirs. An account on a team MUST be offered to use the agent just themselves, and admins to share it with the team instead (see team connections).

#### Scenario: Connect from a chat app

- **GIVEN** a member adds the hosted MCP server to their chat app
- **WHEN** they sign in with their passkey and choose Just me
- **THEN** the chat app's agent can list the team's runs

#### Scenario: Connect before joining a team

- **GIVEN** a mentor signed in to Cloud but isn't on a team
- **WHEN** they connect their chat app and ask it to create Team 581
- **THEN** the agent creates the team, with the mentor as its admin, and can then list its runs

### Requirement: Offer only what the connection can do

The hosted MCP server SHALL list only the commands a connection can use when it lists them, and connected agents MUST get the new list when that changes, ex. when the account joins a team. A call to a command the connection can't use now MUST fail and say why. An account without a team MUST only get the account commands, `team_create`, and `member_create`.

#### Scenario: Join a team

- **GIVEN** an agent connected to an account without a team
- **WHEN** it joins a team with `member_create`
- **THEN** its command list gains `run_list` and loses `team_create`

### Requirement: Admin commands

Commands that change the team's members, invites, storage, or default team number SHALL be for admins only. A team connection MUST NOT get the account, team, member, invite, or storage commands that change anything.

#### Scenario: Member who isn't an admin

- **GIVEN** a member's agent is connected
- **WHEN** it lists the available commands
- **THEN** it sees `member_list` and `storage_get`, but not `member_update`, `invite_create`, or `storage_update`

### Requirement: Team management

Agents SHALL be able to read the team and its members, create or join a team, change its default team number, make members admins or stop them being admins, remove members, leave, make and revoke their own invite link, and change the account's display name, following the rules of Studio's Cloud page, ex. a team needs another admin before one steps down. Removing a member MUST offer to disconnect the team connections they made.

#### Scenario: Promote a member

- **GIVEN** an admin's agent is connected
- **WHEN** the admin asks it to make Sam an admin
- **THEN** it calls `member_update` and Sam is an admin in Studio

#### Scenario: Leave the team

- **GIVEN** a member's agent is connected
- **WHEN** it calls `member_delete` with the member's own ID
- **THEN** the member leaves the team, and the agent keeps acting as their account without a team

### Requirement: What agents can't do

Connections SHALL NOT be able to create an account, sign in or out, change sign-in methods, delete the account, delete the team, see or disconnect connected agents, change end-to-end encryption or replace the team secret, reach the team's API key or Add a device links, or change files in the team's storage.

#### Scenario: Agent tries to turn on encryption

- **GIVEN** an admin's agent is connected
- **WHEN** it looks for a way to turn on end-to-end encryption
- **THEN** no command does that, and `team_get` only says whether it's on

### Requirement: Storage secrets stay in Cloud

`storage_get` SHALL return the team's storage connection without its secret key, password, or private key, and no result or summary MUST ever include them. `storage_update` MUST take a whole connection, or changes it merges into the current one, so changing the bucket or root folder doesn't need the secret again. Since Cloud can't reach the team's storage, it MUST save the connection without checking it and warn the agent to have the user check it on Studio's Cloud page.

#### Scenario: Change the bucket

- **GIVEN** the team's storage is the `logs` bucket on R2
- **WHEN** an admin's agent calls `storage_update` with only `bucket` set to `logs-2027`
- **THEN** the connection uses `logs-2027` with the same keys
- **AND** the result has no secret key and warns that the connection wasn't checked

### Requirement: Never take a team secret

Cloud SHALL refuse any call with an input that holds a team secret, the part of an invite or Add a device link after `#`, without acting on it or keeping the input. `member_create`'s invite input MUST describe the link without that part, with a pattern that clients checking inputs refuse before sending.

#### Scenario: Agent pastes a whole invite link

- **GIVEN** an invite link with `#secret=` at its end
- **WHEN** an agent calls `member_create` with the whole link
- **THEN** Cloud refuses, the account doesn't join, and the error says to leave out the part after `#` and open the whole link in Studio

### Requirement: Team connections

An admin SHALL be able to connect a team-wide agent, such as a team's chat bot, by sharing it with everyone on the team when connecting it. It MUST reach the team's runs, files, Cloud dashboards, and Cloud robot projects, and read but not change the team, its members, and its storage connection. Its edits MUST be made as the agent's client name and the team's name, not the admin's. Members who aren't admins MUST NOT be offered to share an agent.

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

The Cloud page SHALL list the account's own connected agents, on a team or not, and every admin MUST also see the team's connections. Each MUST show its client name, who connected it, and when it was last used, with a Disconnect button, and disconnecting MUST stop it right away.

#### Scenario: Disconnect an old agent

- **GIVEN** a member connected an agent they no longer use
- **WHEN** they click Disconnect next to it on the Cloud page
- **THEN** the agent's next command fails and asks it to sign in again

### Requirement: Account connections outlive membership

An account connection SHALL last until it's disconnected or the account is deleted. Leaving or being removed from a team MUST only cut the connection off from that team: its next command for the team fails and says the account isn't on a team. The team MUST NOT have a setting that turns the hosted MCP server off, since it reaches nothing members can't already reach.

#### Scenario: A member is removed

- **GIVEN** a member connected their chat app's agent
- **WHEN** an admin removes the member
- **THEN** the agent's next `run_list` fails and says the account isn't on a team
- **AND** `account_get` still works

### Requirement: No API key

The hosted MCP server SHALL NOT accept the team's API key (see the cloud-api spec), and agents MUST connect as an account or as the team instead.

#### Scenario: Tool tries the API key

- **WHEN** a tool calls the hosted MCP server with the key from `.doglog/api-key`
- **THEN** Cloud refuses and says to connect by signing in

### Requirement: End-to-end encryption

With end-to-end encryption on, the hosted MCP server SHALL NOT offer the dashboard, pane, binding, robot, `invite_get`, or `invite_create` commands, since an encrypted team's invite link has the team secret. `file_get` MUST NOT give download links, `storage_get` MUST only say the connection is encrypted, and `storage_update` MUST fail and say to use Studio. When an admin turns end-to-end encryption on or off, connected agents MUST get the new command list.

#### Scenario: Encrypted team

- **GIVEN** a team with end-to-end encryption on
- **WHEN** a member's agent lists the available commands
- **THEN** it sees run, file, team, and member commands, but no dashboard, pane, binding, or robot commands

#### Scenario: An admin turns encryption on

- **GIVEN** a member's agent is connected to a team with end-to-end encryption off
- **WHEN** an admin turns end-to-end encryption on
- **THEN** the agent's command list no longer has the dashboard, pane, binding, or robot commands

### Requirement: Agent instructions for the connection

The server's instructions SHALL say that the agent acts as the account that connected it or as the team, which `account_get` tells, that an account without a team can create or join one, that Studio's own agent access (see the agent-control spec) works with an encrypted team's dashboards, and never to send Cloud a team secret. They MUST say to read values by downloading a log and reading it with wpilog-parser, and warn that anyone with a download link can use it until it expires.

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

Settings' AI agents setting SHALL always offer the hosted MCP server as Remote MCP (see the agent-control spec), with its URL and buttons that add it to agents with an install link, on desktop and the web, signed in to Cloud or not. Install links MUST name the server `doglog`, like Studio's own MCP server.

#### Scenario: Add it from the web app

- **GIVEN** someone signed in to Cloud in the web app
- **WHEN** they open Settings
- **THEN** they can copy the hosted MCP server's URL

#### Scenario: Not signed in

- **GIVEN** a user who isn't signed in to Cloud
- **WHEN** they add the hosted MCP server from Settings to their agent
- **THEN** the agent asks them to sign in to Cloud when it connects
