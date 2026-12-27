# Relay Specification

## Purpose

DogLog Relay lets a teammate view live robot data over the internet through a Studio instance connected directly to a linked robot. Studio calls this feature Relay. Robot dashboard sharing works independently.

## Requirements

### Requirement: Team access

Relay SHALL default to enabled on existing and new robot links. Any member can change this on the Cloud page. Every current team member, including the person sharing from another device, MAY view without approval. Guests MUST NOT participate. On encrypted teams, member devices MUST have the current secret. An authorized Systemcore MUST receive only a link-specific signaling key. Relay MUST NOT require a separate linking confirmation.

#### Scenario: Revoke access

- **WHEN** a device learns of sign-out, membership removal, a disabled or transferred link, or unlinking
- **THEN** it ends affected sessions and pending requests immediately and clears their reconnect intent
- **AND** relinking even the same robot cannot restore that access
- **AND** recordings already received remain on the viewer's device

#### Scenario: Authorization changes

- **WHEN** the team changes encryption settings or replaces its secret
- **THEN** peers close existing sessions and can resume only after fresh authorization
- **AND** on unexpected Cloud loss existing streams may continue for up to 30 seconds before suspending until reauthorized

### Requirement: Automatic sharing

Desktop and web Studio SHALL offer Relay while directly receiving live robot code data from a verified team link, even in the background where supported. Dashboard sharing alone, a simulator, a remote source, iOS and robot-hosted browsers MUST NOT provide a stream. The Systemcore service SHALL offer a stream automatically when team Relay is enabled and robot state permits it. Member devices need no additional robot software. No telemetry leaves for Relay without a viewer.

#### Scenario: Watch from home

- **WHEN** a member selects a linked robot in web, desktop or iOS Studio
- **THEN** Studio connects through an available teammate or waits for one
- **AND** the viewer can work with local logs alongside the single live session

#### Scenario: Unavailable runtime

- **WHEN** a device lacks peer data channels
- **THEN** local connections and dashboard sync continue without offering unsupported Relay actions
- **AND** incompatible Relay versions never exchange telemetry or interrupt other Cloud services

### Requirement: Discovery and intent

Sources and the command palette SHALL offer Connect remotely with nested robot choices. The native iOS Connect sheet and Linked robots page SHALL offer the same destinations. Show current link names and distinguish available, offline and disabled robots. Guide signed-out users to Cloud sign-in, people without teams to team setup, teams without robots to linking and disabled links to management. Preserve local Connect, simulator fallback, shortcuts and download addresses.

#### Scenario: Choose a destination

- **WHEN** both direct and remote access exist
- **THEN** both are available and Studio keeps the selected route until explicitly changed
- **AND** Studio remembers the last remote choice separately and never falls back from local to remote

#### Scenario: Restore a session

- **WHEN** Studio restores an active remote recording
- **THEN** it resumes the same link after authorization unless explicitly disconnected
- **AND** selecting another link follows normal live session replacement rules

#### Scenario: Agent request

- **WHEN** a Studio agent lists or selects remote robots
- **THEN** it can use the same destinations and access rules as the user
- **AND** generic connect keeps its local behavior and existing restrictions on reading values still apply

### Requirement: Sharing controls

The Cloud page SHALL show availability, viewers and access controls per linked robot. A sharing device SHALL show the viewer count in the sidebar, with names, total upload rate and each viewer's connection quality in details. Settings and the sidebar SHALL let users pause sharing on this device or resume immediately. Retain the pause across windows, restarts and robot changes. Show a paused indicator when otherwise eligible.

#### Scenario: Pause on a laptop

- **WHEN** someone pauses for one hour, indefinitely or until the suggested local time
- **THEN** all streams from this installation close immediately and other devices can take over
- **AND** offer only one time-of-day choice, 6 PM today before 6 PM or 8 AM tomorrow thereafter
- **AND** show when a timed pause expires and resume automatically at expiry

### Requirement: Read-only live data

Remote sessions SHALL expose the robot code entries visible in a direct session, including types, properties, schemas, arrays and structured data. Exclude internal Studio topics, camera streams, separate diagnostics and local Driver Station connections. The viewer SHALL compute derived data, units and visualization locally. No user, agent or extension MAY write through Relay, including tuning.

#### Scenario: Join a running robot

- **WHEN** a viewer connects
- **THEN** it receives the catalog and latest available values without earlier history
- **AND** graphs preserve relative robot timestamps despite delivery jitter
- **AND** the viewer can browse entries, use dashboards and scrub the timeline

#### Scenario: Bandwidth and load

- **WHEN** either peer reduces live bandwidth
- **THEN** prioritize entries the viewer uses without overriding the sharing device's bandwidth preference
- **AND** otherwise attempt every received update
- **AND** under congestion favor recent values, warn of degraded quality, and disconnect persistently slow viewers if necessary to protect local operation

### Requirement: Continuity and recording

Studio SHALL distribute new viewers among compatible providers, preferring the least busy member device before Systemcore, with a two-viewer limit only on Systemcore or moving healthy sessions. Share connections across local windows where supported. Show the provider's display name, direct or relayed transport, rates, estimated delay and round-trip time. Detect stalled connections independently of value changes.

#### Scenario: Provider disappears

- **WHEN** the current provider stops
- **THEN** Studio retries with backoff, responds to availability changes and can switch providers for the same link
- **AND** it keeps one source, timeline and recording, preserving gaps and handling robot clock resets
- **AND** explicit disconnect cancels retries

#### Scenario: Export

- **WHEN** a remote session is recorded, restored or exported
- **THEN** use only data received by that viewer and identify the remote origin and robot
- **AND** omit provider identity, network details and credentials from recording metadata

### Requirement: Privacy and connectivity

Peers SHALL encrypt telemetry end to end and protect signaling with the team secret when enabled. Try direct communication first. Only authorized, accepted pairs MAY request short-lived, rate-limited relay service credentials after direct failure. Cloud MUST NOT persist telemetry or viewing histories. Count successful viewing sessions in aggregate once across retries and failovers.

#### Scenario: Restricted network

- **WHEN** direct negotiation fails
- **THEN** try the managed relay automatically and report failure if unavailable
- **AND** a relay service outage leaves direct connections usable
