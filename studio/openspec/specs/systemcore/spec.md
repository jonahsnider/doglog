# systemcore Specification

## Purpose

Let a team open DogLog Studio from its Systemcore for development, tuning during bringup and debugging between matches. Studio is not a driver dashboard.

## Requirements

### Requirement: Install and run offline

Each regular Studio release SHALL include a standalone .ipk with the same version and DogLog Studio name. Teams SHALL install, launch and update it through the Systemcore web interface independently of robot projects, programming language and logging library. The local service SHALL start at boot even with no browsers connected. Studio MUST NOT check for or install updates itself.

#### Scenario: Boot without a browser

- **WHEN** Systemcore starts
- **THEN** the same service serves the offline app, manages logs and participates in dashboard sharing
- **AND** visiting browsers handle rendering and log analysis

#### Scenario: First visit without internet

- **GIVEN** a laptop that has never opened Studio and a robot with no internet access
- **WHEN** a student launches Studio from the robot
- **THEN** the full editor, widgets, field models, fonts, tuning and playback work without an external service
- **AND** Studio shows its installed version and explains how to update through the package manager

### Requirement: Preserve data through updates

Reboots, robot code deployments and package upgrades MUST preserve service data. Uninstalling SHALL clear Studio-owned service state only. A reimage can lose this state. The service MUST NOT treat uninstall as a shared dashboard close or an unlink.

#### Scenario: Remove and reinstall

- **WHEN** a team uninstalls Studio
- **THEN** robot logs, the robot identity, links, Cloud data and browser data remain untouched
- **AND** after reinstall, other clients can share their retained copies again

### Requirement: Start live on the hosting robot

The browser SHALL connect automatically to robot code and read-only diagnostics at the page hostname. Studio SHALL omit target settings, discovery, saved robots, simulator fallback, automatic live recording and recording restore. It SHALL keep disconnect, reconnect, automatic retry after a dropped connection, local file picking and drag and drop. An explicit disconnect MUST stop retries until the user reconnects or opens Studio again. A user MAY review logs alongside live data.

#### Scenario: Debug a crashing program

- **WHEN** robot code repeatedly restarts
- **THEN** diagnostics remain usable while available and Studio retries robot code without asking for an address
- **AND** losing telemetry does not interrupt an open log or dashboard editing

### Requirement: Browser preferences and platform limits

Personal dashboards, preferences and the last viewed dashboard SHALL be local to each browser origin. Studio SHALL hide inapplicable settings, keep Cloud visible in the sidebar with an unsupported explanation and omit sign-in, Cloud connections and robot link management. The app MUST work on the robot's HTTP origin without secure-context-only browser APIs.

#### Scenario: Return to the robot

- **WHEN** a student opens Studio
- **THEN** Studio restores their last dashboard if available, otherwise an available shared dashboard or the normal empty state
- **AND** another student's browser retains its own preferences and selection

### Requirement: Persistent sharing peer

The service SHALL act as a signed-out peer under the shared-dashboards spec even without an open browser. It SHALL store robot documents, exposed guest copies, folders, ordering and closure information on disk, separate from the application's files. The dashboard service MUST NOT persist presence, appear as a user, store Cloud credentials or bridge dashboards directly to Cloud.

#### Scenario: An authorized laptop disconnects

- **WHEN** a laptop stops bridging a linked team
- **THEN** the service retains exposed copies as a guest without needing credentials

### Requirement: Collaborate directly

Hosted browsers SHALL collaborate directly through the service, including presence, with telemetry and tuning going directly to NetworkTables. Anyone on the robot network MAY edit without signing in. New dashboards SHALL default to robot-only sharing once identified, with personal dashboards available explicitly.

#### Scenario: First start without robot code

- **GIVEN** the service has never verified a robot identity
- **WHEN** robot code is down
- **THEN** personal dashboards and available diagnostics work and shared dashboard creation waits for identification

#### Scenario: Simultaneous edits while robot code is down

- **GIVEN** a previously identified robot has rebooted without starting robot code successfully
- **WHEN** two browsers edit the same saved dashboard
- **THEN** they see independent edits merge, with the usual presence, local undo, locking, confirmed close and reopen behavior
- **AND** the service retains their changes even after both browsers close

#### Scenario: Rejoin a linked robot

- **WHEN** NetworkTables returns
- **THEN** the service verifies identity before exchanging robot dashboards and checks the current link before publishing guest copies
- **AND** only a verified member client can relay guest edits to Cloud
- **AND** a changed robot identity or link never receives the previous identity's or link's edits

### Requirement: Discover the service

Regular desktop Studio SHALL automatically check for a compatible service on the configured robot at a known port without new settings. It SHALL support direct dashboard access during robot code outages. It MUST preserve normal sharing on robots without the service and avoid publishing cached edits to an unverified identity. A protocol mismatch MUST isolate incompatible dashboard exchange and explain which installation needs an update without blocking telemetry or log access.

#### Scenario: Connect over USB after using Wi-Fi

- **WHEN** desktop Studio discovers the same identified service at another address
- **THEN** the same dashboards appear once, even if NetworkTables is also available

### Requirement: Browse robot storage

Studio SHALL use the shared runs table, search, selection and shortcuts to browse internal and USB logs directly, without syncing or fetching contents in advance. It SHALL show free space per volume, size and storage, recognize .wpilog, .wpilog.zst, .wpilogxz, .hoot, and .revlog regardless of name, and open or download individual files on demand.

#### Scenario: Browse several seasons of runs

- **WHEN** the robot holds hundreds of logs from several seasons
- **THEN** Studio groups related files into runs, newest first, under collapsible dates including the year
- **AND** search covers all runs while only rows near the viewport are rendered
- **AND** checking whether transfers are paused does not rescan the log directories
- **AND** an unrecognized file name appears as its own run dated by its modification time

#### Scenario: Browse robot logs on a phone

- **WHEN** a student opens the logs page on a phone
- **THEN** each run's size ends the line with its name or start time, and its file counts and storage go below
- **AND** a name that doesn't fit ends in an ellipsis

#### Scenario: Review a renamed test

- **WHEN** a student selects a descriptively named log on USB
- **THEN** Studio can open it in the normal viewer or download it to the student's device

### Requirement: Manage robot files

Users SHALL be able to rename files in place preserving extensions and permanently delete one or more selected logs. Studio MUST warn when a rename breaks desktop download naming rules, prevent overwrite and confirm deletion with the selection count, total size and permanence. Studio SHOULD guard files known to be actively written while allowing a snapshot to be opened when disabled. Studio MUST NOT offer uploads, folder creation or moving files on the robot.

#### Scenario: Free storage

- **WHEN** a user confirms deleting selected logs
- **THEN** Studio removes only those files, reports any failures and refreshes the listing and free space

### Requirement: Protect robot performance

The service MUST block renames and deletions and pause log transfers immediately while enabled, including transfers in progress. Operations SHALL become available after ten continuous seconds disabled. Stopped robot code counts as disabled. Studio MUST NOT queue destructive requests for later execution. Live telemetry, tuning and analysis of loaded logs SHALL remain available.

#### Scenario: Enable during download

- **WHEN** the robot enables mid-transfer and briefly disables for less than ten seconds
- **THEN** the transfer stays paused until the full disabled interval passes and resumes without mixing different files

### Requirement: Limit access

The service SHALL accept legitimate Studio clients without account authentication and reject unrelated website origins for data requests and collaboration connections. File operations MUST be confined to supported log files inside configured log roots, including when resolving links. The service MUST NOT expose arbitrary filesystem paths.

#### Scenario: Unrelated website requests a deletion

- **WHEN** another website sends a request to delete a log from the student's browser
- **THEN** the request fails without changing any files

### Requirement: Validate resource usage

The service SHALL support local testing with simulated telemetry and sample log directories. Releases SHALL support both 2 GB and 4 GB models. Before shipping, measure package size, CPU, memory and network traffic at idle, with one browser and with several collaborating browsers. Establish and verify budgets on the 2 GB model using prototype measurements, prioritizing robot code responsiveness.

#### Scenario: Verify a release on hardware

- **WHEN** testing the package on Systemcore
- **THEN** verify install, boot, offline launch, update, uninstall and resource budgets including live tuning during concurrent use

### Requirement: Autonomous uploads and Relay

When a signed-in member connects directly to a verified team robot, Studio SHALL register Systemcore automatically. Relay SHALL follow the existing team setting for that robot. Uploads MUST default to off. An admin MAY enable uploads from the linked robot's menu while connected and disable them remotely. Systemcore Settings SHALL show read-only Cloud status, including the team, Relay availability, upload state and time of the last successful upload when available.

#### Scenario: Practice without a laptop

- **GIVEN** Relay is enabled and an admin approved uploads on a trusted robot network
- **WHEN** the robot restarts with internet access and no browsers open
- **THEN** the service can upload finished logs and provide live data to authorized viewers
- **AND** guests using the robot's web interface remain signed out

### Requirement: Autonomous service authorization

The separate background service MUST use a device credential bound to the installation and link, keep account sessions and the team secret off the controller, and stop on loss of authorization. It MUST suspend both features while field management is attached or the control word is unknown.

#### Scenario: Access changes

- **WHEN** the link is removed, transferred or the team changes encryption
- **THEN** the previous device grant stops working
- **AND** replacing or removing storage turns off automatic uploads
