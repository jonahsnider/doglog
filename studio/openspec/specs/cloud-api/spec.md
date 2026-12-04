# cloud-api Specification

## Purpose

Define Cloud's HTTP API, which a team's own tools, such as one that records and uploads match videos, use to add runs and files to the team's runs in Cloud without Studio (see the log-storage spec). Tools upload files to the team's storage themselves, since Cloud doesn't read or write it.

## Requirements

### Requirement: Team API key

Each Cloud team with storage SHALL have one API key, and MUST NOT have others. An admin's Studio MUST write it in plain text to `.doglog/api-key` in the storage's root folder when storage is connected, so any tool that can reach the storage can use the API without setup. Anyone who can read the key could already change every file in storage, so it isn't kept secret from them. Studio MUST NOT show the `.doglog` folder in Files or the timeline, or treat it as part of a run.

#### Scenario: A tool finds the key

- **GIVEN** the team's storage is connected
- **WHEN** the team's video tool reads `.doglog/api-key` from the storage
- **THEN** it can use the API for the team without anyone giving it a key

### Requirement: What the key can do

The API key SHALL read and change the team's runs and files in Cloud, the same as members can, and MUST NOT reach the team's members, invites, dashboards, storage connection, or any other team.

#### Scenario: Key can't change the team

- **WHEN** a tool uses the team's API key to remove a member
- **THEN** Cloud refuses, saying the key can only change runs and files

### Requirement: Replace the API key

Removing a member and replacing the storage's credentials SHALL make a new API key. The old key MUST keep working until the new one is written to storage, then stop. When the Studio that made the change can't reach the storage, ex. the web app with SFTP storage, the next member's Studio that can reach it MUST write the new key. A tool that reads the key from storage each time it runs keeps working.

#### Scenario: Remove a member

- **GIVEN** the team's video tool reads the API key from storage each time it runs
- **WHEN** an admin removes a member in the desktop app
- **THEN** the admin's Studio writes a new key to storage, the old key stops working, and the tool's next run uses the new key

#### Scenario: Removed in the web app

- **GIVEN** the team's storage is an SFTP server
- **WHEN** an admin removes a member in the web app
- **THEN** the old key keeps working until a member opens the desktop app's Logs page, whose Studio writes the new key

### Requirement: Runs and files

The API SHALL let tools list, read, add, change, and remove runs and files: add a file by its path, size, and kind, link it to a run, and set a video's camera, sync, and YouTube link, and a run's details (see the log-storage spec's run details). Run details MUST be optional, since Studio works them out when a member opens the run. The API MUST list files a page of at most 500 at a time, with the runs they're in, so no request reads every season of a team's runs.

#### Scenario: List a team's files

- **GIVEN** the team has 2,000 files in storage
- **WHEN** a tool lists them through the API
- **THEN** it gets them a page at a time, each with the runs its files are in and a cursor for the next page

#### Scenario: Upload a match video

- **GIVEN** a tool uploaded `stands.mp4` to `2027/CAPH/Q18/` in the team's storage
- **WHEN** it adds the file through the API as Stands with an offset of -3.42 seconds
- **THEN** members see the synced video in CAPH Q18 right away

#### Scenario: Log without its details

- **WHEN** a tool adds `WPILIB_20270313_233512_CAPH_Q21.wpilog` through the API without its duration
- **THEN** CAPH Q21 is in the timeline, and its duration is filled in once a member opens it

### Requirement: Files the API adds and removes

A file added without a run SHALL join one like a file Studio finds in storage (see the log-storage spec's group files found in storage). A file added before it's in storage MUST show as missing until Studio finds it there. Removing a file MUST only remove it from Cloud, since Cloud doesn't read or write storage.

#### Scenario: Added before uploading

- **WHEN** a tool adds `stands.mp4` to CAPH Q18 through the API, then uploads it to storage
- **THEN** the video shows as missing until a member's Studio lists the storage, then shows normally

### Requirement: Only known fields

The API SHALL refuse fields it doesn't know, naming them, instead of ignoring them. Tools MUST keep their own data in the team's storage, since Cloud doesn't keep it.

#### Scenario: A field the API doesn't know

- **WHEN** a tool adds a video with a `confidence` field
- **THEN** Cloud refuses, saying it doesn't know `confidence` and that tools keep their own data in the team's storage

### Requirement: API versions

Each request SHALL name the version of the API it uses. A change that would break tools using a version MUST come in a new version, and Cloud MUST keep each version working for at least a year after the next one is released. Cloud MUST publish a reference for each version.

#### Scenario: A new version

- **GIVEN** a tool uses version 1 of the API
- **WHEN** version 2 renames a field
- **THEN** the tool keeps working with version 1 for at least a year
