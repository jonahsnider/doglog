# log-storage Specification

## Purpose

Define how a Cloud team keeps its logs and match videos in storage the team owns, such as an S3-compatible bucket or an SFTP server on a NAS, so every member can find, open, and add to the team's logs and videos from any device. The storage holds the files in plain folders, so the team's archive stays readable without Studio. Cloud keeps the team's runs: which files belong to each and what Studio shows about them, such as each video's sync. Other tools can add files to storage and describe them through Cloud's API (see the cloud-api spec).

## Requirements

### Requirement: Team storage connection

Each Cloud team SHALL have at most one storage connection. Only admins MUST be able to set it up, replace its credentials, or remove it, from the Cloud page. Every member MUST be able to use it, and Studio MUST NOT show its credentials to anyone, admins included, once it's saved. Storage needs a Cloud team, and Studio without one MUST keep syncing logs from the robot to the sync folder (see the log-sync spec).

#### Scenario: A member opens the Logs page

- **GIVEN** an admin connected the team's storage
- **WHEN** a member opens the Logs page
- **THEN** they see the team's runs from storage without entering anything

#### Scenario: A member looks for the credentials

- **GIVEN** the team's storage is connected
- **WHEN** any member, admin or not, opens the storage connection on the Cloud page
- **THEN** they see its kind, endpoint, bucket or host, and root folder, but not its secret key or password

### Requirement: Kinds of storage

Studio SHALL connect to S3-compatible storage and to SFTP servers, and MUST NOT offer FTP. Setup MUST offer presets for Cloudflare R2, Backblaze B2, Amazon S3, and Google Cloud Storage that fill in what the provider needs, alongside Other S3-compatible and SFTP. SFTP MUST accept a password or a private key, and MUST NOT ask to trust the server's host key. Each connection MAY name a root folder in the bucket or server, and Studio MUST keep everything it reads and writes inside it.

#### Scenario: Set up R2

- **GIVEN** an admin chooses the Cloudflare R2 preset
- **WHEN** they enter their account ID, bucket, and access key
- **THEN** Studio fills in R2's endpoint and region without the admin looking them up

#### Scenario: Share a bucket with other data

- **GIVEN** the team's bucket already holds other files under `teams/`
- **WHEN** an admin sets the root folder to `doglog`
- **THEN** Studio only lists and writes files under `doglog/`

### Requirement: Set up storage

Setup SHALL happen in a dialog with three steps: choosing the kind of storage, from cards showing each provider's logo and what it asks for, entering its details, then checking and saving it. Replacing credentials MUST start at the details with the kind already chosen. The web app MUST still list SFTP, and choosing it MUST explain that it needs the desktop app, with a download of it, instead of asking for details.

#### Scenario: Create a bucket for the team

- **GIVEN** an admin chooses the Cloudflare R2, Backblaze B2, Amazon S3, or Google Cloud Storage preset for a new connection
- **WHEN** they enter an unused bucket name and any region the preset needs, then open the bucket setup instructions
- **THEN** Studio shows numbered steps: copyable commands to create a private bucket and configure it for browser access, then where to create a key that only works with that bucket
- **AND** Studio does not run the commands or include the connection's credentials in them

#### Scenario: Find the key for Google Cloud Storage

- **GIVEN** an admin chooses Google Cloud Storage
- **WHEN** they reach the details
- **THEN** the key fields use Google's names, access ID and secret, show an example of each, and say to create an HMAC key for a service account under Interoperability in Cloud Storage's settings

#### Scenario: Leave setup to find a key

- **GIVEN** an admin entered some of the details and closed the dialog to create a key
- **WHEN** they open setup again before Studio reloads
- **THEN** it continues where they left off
- **AND** Studio never writes the unfinished details to disk

#### Scenario: Choose SFTP in the web app

- **GIVEN** an admin sets up storage in the web app
- **WHEN** they choose SFTP
- **THEN** Studio says SFTP needs the desktop app and offers to download it

### Requirement: Storage the web app can't reach

S3-compatible storage at an HTTPS address SHALL work in the web, desktop, and iOS apps. SFTP, and S3-compatible storage at a local network or `http://` address, SHALL work only in the desktop and iOS apps, since browsers can't open SSH connections or reach local addresses from a website. For those, the web app MUST still show the team's runs, and MUST say the storage needs the desktop app, with a download of it, when opening a run or Files or uploading (see the log-sync spec's apps only).

#### Scenario: NAS at the school

- **GIVEN** the team's storage is an SFTP server on a NAS at the school
- **WHEN** a member opens the Logs page in the web app
- **THEN** they see the team's runs
- **WHEN** they open one
- **THEN** Studio says the team's storage needs the desktop app and offers to download it

### Requirement: Read-only storage

Admins SHALL be able to choose read-only access before connecting or replacing credentials. Studio MUST explain who can read the credentials, what Cloud stores, and how to limit access. In read-only mode, Studio MUST only list files during setup, leave bucket settings unchanged, and let members browse and download files without upload or file management controls. The team keeps this mode until an admin changes it.

#### Scenario: Browse an archive

- **WHEN** an admin selects read-only access
- **THEN** Studio lists files without writing or deleting a test file
- **AND** the team sees read-only access in storage settings

### Requirement: Check a connection

Unless the admin chooses read-only access, Studio SHALL show each check as it lists files, writes a test file in the root folder, reads it, and deletes it. A denied write MUST offer read-only access. A denied delete MUST allow uploads but prevent moves, renames, and deletes. For other failures, Studio MUST name the step and likely cause and let admins retry, edit, or save anyway. Network errors alone MUST NOT restrict access.

#### Scenario: Detect a read-only key

- **GIVEN** storage allows listing but denies a test write
- **WHEN** the admin chooses to connect
- **THEN** Studio saves a read-only connection for the team

### Requirement: Set up CORS for web access

After a successful test write, the desktop app SHALL set the bucket's CORS rules so the web app can reach it. If the CORS update fails, the desktop app MUST still save the connection and explain that the web app may not reach the storage and how to add the rule. If the web app's connection check fails because of CORS, it MUST explain how to add the rule and show config only in a format the provider accepts.

#### Scenario: Set up from the web app

- **GIVEN** an admin sets up a new R2 bucket in the web app
- **WHEN** the check can't reach the bucket because of CORS
- **THEN** Studio shows the CORS rule to paste into R2's settings, and checks again when asked

#### Scenario: Provider takes a different format

- **GIVEN** an admin sets up a Google Cloud Storage bucket in the web app
- **WHEN** the check can't reach the bucket because of CORS
- **THEN** Studio shows the rule in Google Cloud's own format with the command that adds it, not the format other providers' consoles take

#### Scenario: Key can't change the bucket's settings

- **GIVEN** an admin sets up a Google Cloud Storage bucket in the desktop app with a key that can read and write files but not change the bucket's settings
- **WHEN** the check passes but setting the CORS rules is denied
- **THEN** Studio confirms the save, warns that browser access may need setup, and shows one command to update the CORS rules

#### Scenario: No rule to paste

- **GIVEN** an admin sets up storage whose console can't take the rule Studio would show, ex. Backblaze B2 or another S3-compatible server
- **WHEN** the check can't reach the bucket because of CORS
- **THEN** Studio explains what the rule must allow without showing config to paste

### Requirement: Credentials on every member's device

Cloud SHALL keep the connection's credentials, encrypted with the team secret when the team uses end-to-end encryption (see the team-secret spec). Every member's Studio MUST keep them on the device so storage works without reaching Cloud. Signing out or leaving the team MUST delete the credentials and the team's runs from the device, but not logs in the sync folder.

#### Scenario: Upload at practice without internet

- **GIVEN** a member opened the Logs page once while online
- **WHEN** Studio can reach the team's NAS at the school but not Cloud
- **THEN** logs still upload to the NAS

#### Scenario: Leave the team

- **GIVEN** a member has synced and uploaded logs on their laptop
- **WHEN** they leave the team
- **THEN** Studio no longer shows or reaches the team's storage
- **AND** the logs in their sync folder stay

### Requirement: Removed members keep credentials

Removing a member SHALL NOT revoke their access to the team's storage, since their Studio, or a copy of it, may still have the credentials. The Cloud page MUST say so when an admin removes a member while storage is connected, and MUST offer Replace credentials, which saves new credentials for the same storage after checking them. Removing a member and replacing credentials also revoke the team's API key (see the cloud-api spec).

#### Scenario: Remove a member

- **GIVEN** the team's storage is connected
- **WHEN** an admin removes a member
- **THEN** Studio warns that the member may still be able to reach the team's storage until its credentials are replaced
- **AND** offers Replace credentials

### Requirement: Every member can change storage

Every member SHALL be able to upload, rename, move, and delete anything in the team's storage, the same as admins, and Studio MUST update the team's runs in Cloud to match. Deleting MUST ask to confirm first, naming what will be deleted and that it can't be undone unless the storage keeps old versions.

#### Scenario: Delete a run

- **GIVEN** a member selects the `2027/CAPH/Q12` folder
- **WHEN** they choose Delete
- **THEN** Studio asks to confirm deleting the folder and its 5 files before deleting anything

### Requirement: Runs

A run SHALL be one robot log, with its parts if WPILib split it into several files, every supplementary log (including custom formats) whose recording overlaps it, and every video linked to it. A log that covers many enables, such as a practice session, MUST stay one run. A video that isn't linked to a log yet MUST be a run of its own. Runs MUST NOT contain other runs.

#### Scenario: Qualification match

- **GIVEN** the robot logged `WPILIB_20270313_231204_CAPH_Q18.wpilog` and `CAPH_Q18_rio_2027-03-13_23-12-04.hoot`
- **AND** a member uploaded `stands.mp4` and linked a YouTube video of the broadcast to the match
- **THEN** CAPH Q18 is one run with two logs and two videos

### Requirement: Cloud keeps the runs

Cloud SHALL keep the team's runs: which files in storage belong to each run, by their paths, and what Studio shows about them, so every member sees changes as they happen without reading anything from storage. Storage MUST only hold the files, and Cloud MUST NOT keep copies of them. The team's runs in Cloud aren't encrypted, so Cloud can read them, but it MUST NOT receive what's in the logs and videos.

#### Scenario: A teammate uploads a match

- **GIVEN** two members have the Logs page open
- **WHEN** one of them uploads CAPH Q19
- **THEN** CAPH Q19 shows up on the other's page right away

#### Scenario: What Cloud knows about a match

- **GIVEN** CAPH Q18 is in the team's storage
- **THEN** Cloud has its file names, start time, duration, and the sync of its stands video
- **AND** Cloud doesn't have what's in its logs and video

### Requirement: Sync only changes

Studio SHALL keep a copy of the team's runs on the device, and after its first sync MUST only read the runs, files, and removals that changed since, so a change costs the same however many runs the team has. Cloud MUST remember removals for 30 days. A device that hasn't synced for longer MUST sync its recent runs again, in pages, and MUST keep showing its old copy until that's done.

#### Scenario: A teammate changes one run

- **GIVEN** the team has 2,000 runs, and a member has the Logs page open
- **WHEN** a teammate fills in the details of CAPH Q18
- **THEN** the member's Studio reads CAPH Q18 from Cloud, not the other runs

#### Scenario: Back after the off-season

- **GIVEN** a member last opened Studio 2 months ago
- **WHEN** they open it again
- **THEN** Studio syncs the team's recent runs from the start, showing the runs it had until that's done

### Requirement: Recent runs

Studio SHALL only sync the runs with files in this season's and last season's folders, or outside the season folders, so a device doesn't download every season the team has. Studio MUST load older runs when they're needed: a page at a time from the runs table, when a search matches them, and when a link, upload, or change in Files names them. Older runs Studio loaded MUST stay on the device and get changes like recent runs. Searches for older runs MUST match their files' paths.

#### Scenario: A new laptop

- **GIVEN** the team has runs from 2023 to 2027, and it's 2027
- **WHEN** a member signs in on a new laptop
- **THEN** the runs table shows the runs from 2026 and 2027, with a button that loads older runs

#### Scenario: Search an old event

- **GIVEN** a member's Studio only has recent runs
- **WHEN** they search for `CAFR`
- **THEN** the runs table shows CAFR matches from 2023 too

### Requirement: Folder layout

Studio SHALL upload each run to its own folder, inside the root folder:

- `<season>/<event>/<match>/` for a log from a field match, ex. `2027/CAPH/Q18/`
- `<season>/<date>/<time>/` for other logs, ex. `2027/2027-03-13/14-02-04/`
- `<season>/<date>/Unsorted/` for videos that aren't linked to a log yet

The season is the year the log started. Dates and times MUST be in the time zone of the computer that uploads the log. Files MUST keep the names the robot or the user gave them.

#### Scenario: Practice in the evening

- **GIVEN** a laptop in California syncs a log started at 6:15 PM on March 9
- **WHEN** it uploads the log
- **THEN** the log goes in `2027/2027-03-09/18-15-00/`, even though its file name says March 10 in UTC

### Requirement: Run details

For each run with a log, Cloud SHALL keep its start time with its UTC offset, its duration in seconds, the event and match of a field match, the team number, and whether it has auto and teleop. Studio MUST work these out when it uploads a log, so listing the team's runs never reads a log. For logs Studio didn't upload, Studio MUST show what their names and paths say until a member opens the run, then work out the rest from the downloaded logs and save it to Cloud.

#### Scenario: Upload a match

- **WHEN** Studio uploads the logs of CAPH Q18
- **THEN** Cloud has CAPH Q18 starting at 2027-03-13T16:12:04-07:00, lasting 154.2 seconds, for team 581, with auto and teleop

#### Scenario: Log from another tool

- **GIVEN** another tool uploaded `WPILIB_20270313_233512_CAPH_Q21.wpilog` without its duration
- **WHEN** a member opens the Logs page
- **THEN** CAPH Q21 is in the runs table without a duration
- **WHEN** a member opens CAPH Q21
- **THEN** its duration shows in every member's runs table

#### Scenario: Invalid saved duration

- **GIVEN** a run has a saved duration outside the signed log timestamp range
- **WHEN** a member opens the Logs page
- **THEN** the run appears without a duration and can have its details filled in from its log

### Requirement: Fill in run details

Members SHALL be able to fill in the details of selected runs at once (see Select runs), for runs Cloud doesn't have details for. Studio MUST download their robot logs one at a time without saving them, show its progress, and let the member stop it.

#### Scenario: Connect a bucket of old logs

- **GIVEN** an admin connected a bucket with a season of logs Studio never uploaded
- **WHEN** a member filters the runs table to runs missing details, selects them, and fills in their details
- **THEN** Studio downloads each run's robot log in turn, and every member's runs table shows their durations as they're saved

### Requirement: Videos

Cloud SHALL keep each video's camera name, such as "Stands" or "Broadcast", and its sync offset in seconds, where a moment in the video is the moment in the run's log plus the offset. Uploading a video file MUST also save a frame from it as `<video>.jpg` next to it in storage, shown on its run's row. A YouTube video SHALL only be in Cloud, with its link, and use YouTube's thumbnail for its run's row.

#### Scenario: Video file

- **WHEN** a member uploads `stands.mp4` to CAPH Q18 and syncs it
- **THEN** the run's folder has `stands.mp4` and `stands.mp4.jpg`
- **AND** Cloud has the video as Stands with an offset of -3.42 seconds

#### Scenario: Broadcast

- **WHEN** a member adds a YouTube link to CAPH Q18 as Broadcast
- **THEN** Cloud has the video as Broadcast with its link and an offset of 12.5 seconds
- **AND** nothing is added to storage

### Requirement: Clips from one camera

A camera MAY record several clips of one run. Each clip SHALL be its own video with the same camera and its own offset.

#### Scenario: Several clips from one camera

- **GIVEN** the stands camera stopped between auto and teleop of CAPH Q18
- **WHEN** a member uploads `stands-auto.mp4` and `stands-teleop.mp4` to CAPH Q18 as Stands and syncs them
- **THEN** Cloud has both videos as Stands, one with an offset of -3.42 seconds and the other -21.8 seconds

### Requirement: Find changes in storage

Studio SHALL list the storage to find changes made outside Studio and Cloud's API, such as in the provider's console, and save them to Cloud. It MUST list the storage when the Logs page opens, when its window is focused, and after it uploads something, and MUST only compare files in recent runs' folders (see recent runs). Only a complete listing MUST change the team's runs, and a listing that fails partway MUST NOT change anything.

#### Scenario: Listing fails partway

- **GIVEN** the NAS goes offline while Studio is listing it
- **WHEN** the listing stops partway
- **THEN** no file shows as missing, and the team's runs don't change

### Requirement: Group files found in storage

A file Studio finds in storage that Cloud doesn't have SHALL join a run with the files in its folder, following Runs, or start a new run. A new run MUST start at the time in its log names or, without one, at a date anywhere in its path.

#### Scenario: Another layout

- **GIVEN** someone uploaded a WPILOG and a HOOT log of the same practice to `2026/alpha-robot/2026-11-12/12-38-15/` in the provider's console
- **WHEN** a member opens the Logs page
- **THEN** they're one run, started at the time in the logs' names

#### Scenario: The clock goes back

- **GIVEN** two robot logs started an hour apart at the same local time
- **WHEN** Studio groups the logs in one folder
- **THEN** the logs belong to separate runs

#### Scenario: Every log in one folder

- **GIVEN** a tool uploads every log to `logs/`
- **WHEN** a member opens the Logs page
- **THEN** each robot log is its own run, with the HOOT logs that overlap it

#### Scenario: A larger copy replaces a recording in storage

- **WHEN** a fresh listing shows a larger file at the same path
- **THEN** Cloud updates its size and keeps the file and run IDs

### Requirement: Files moved outside Studio

When a listing no longer has a path Cloud has, but has a file with the same name and size at a new path, Studio SHALL treat it as moved. It MUST keep what Cloud has about the file and move it to the run that fits its new folder.

#### Scenario: Moved in the provider's console

- **GIVEN** `stands.mp4` is synced to CAPH Q18
- **WHEN** someone moves it to the `2027/CAPH/Q19/` folder in the provider's console, and a member opens the Logs page
- **THEN** the video is in CAPH Q19 with the same camera and sync

### Requirement: Missing files

A file Cloud has that a complete listing doesn't SHALL show as missing, and Studio MUST NOT remove it from Cloud on its own. A run with some files missing MUST show a warning on its row, and opening it MUST open the logs still in storage and name the missing ones. A run with every file missing MUST stay in the runs table, marked missing. Files deleted in Studio MUST be removed from Cloud too, so they never show as missing.

#### Scenario: Deleted in the provider's console

- **GIVEN** someone deleted `stands.mp4` from CAPH Q18 in the provider's console
- **WHEN** a member opens the Logs page
- **THEN** CAPH Q18's row warns that a file is missing, and opening CAPH Q18 opens its logs without the video

### Requirement: Remove missing files

Members SHALL be able to remove missing files and runs from Cloud, one at a time or many at once, after confirming. A missing file's menu MUST offer to remove it, and explain that putting it back at its path, or at another path with the same name and size, fixes it instead.

#### Scenario: Remove a missing video

- **GIVEN** `stands.mp4` in CAPH Q18 is missing
- **WHEN** a member opens its menu
- **THEN** it explains how to fix the missing file and offers to remove it from Cloud

#### Scenario: Clear out an old season

- **GIVEN** an admin deleted the `2025` folder in the provider's console
- **WHEN** a member filters the runs table to missing runs, selects every run from 2025, and removes them
- **THEN** Studio asks to confirm, naming how many runs it will remove, before removing them from Cloud

### Requirement: Changes without Cloud

Studio SHALL keep changes to the team's runs that it can't save to Cloud yet, including the files it uploaded to storage, and save them once it reaches Cloud, even after Studio restarts, in the desktop and web apps. When two members changed the same thing, the last change saved MUST win. Without a connection to Cloud, the Logs page MUST show the runs it had last, and say when.

#### Scenario: Practice without internet

- **GIVEN** the team's storage is a NAS at the school, which has no internet
- **WHEN** a member uploads logs to the NAS and syncs a video, closes Studio, and opens it again at home
- **THEN** the logs and the video's sync show up for the rest of the team

### Requirement: Runs table

The Logs page SHALL show runs from the sync folder and Cloud in one table, newest first, grouped by start date with each section's events. Rows MUST omit the date already shown in the heading. Hovering a run's name MUST show a frame from its first video.

#### Scenario: Browse runs by start date

- **WHEN** a member opens the run viewer
- **THEN** each local calendar day has its own heading, with Today and Yesterday for the two most recent calendar days
- **AND** older headings include the weekday, month and day, plus the year outside the current year
- **AND** each row omits the date already shown in the heading

#### Scenario: Offline at an event

- **GIVEN** the laptop synced CAPH Q14, Q17, and Q18 without internet
- **WHEN** the user opens the Logs page
- **THEN** those runs show as not uploaded, next to the team's runs from before going offline

#### Scenario: A video without a date

- **GIVEN** a member uploaded `phone.mov` to a folder without a date in its path
- **WHEN** the user opens the Logs page
- **THEN** it shows first, under a heading saying it has no date, instead of at the end of the runs table

### Requirement: Run rows

Each run in the runs table and in Team logs on iOS and Android SHALL start with a badge, followed by its start time, its event in secondary text when available, its approximate duration, its log and video counts unless it has only one log and no videos, and its status (see Run status). The badge MUST show a match's code, or an icon for other runs.

#### Scenario: Find the eliminations in a day

- **GIVEN** a day has practice, qualification and elimination matches, and runs outside matches
- **WHEN** a member looks through the day's runs
- **THEN** elimination badges stand out most, followed by qualification badges
- **AND** start times line up between matches and other runs

#### Scenario: Browse runs on a phone

- **WHEN** a member opens the run viewer on a phone
- **THEN** each run's duration ends the line with its start time, and its file counts go below the time
- **AND** a duration that doesn't fit goes on its own line

#### Scenario: Inspect a duration

- **GIVEN** a run lasted 1,143.107 seconds and its row in a wide window shows `19 minutes`
- **WHEN** a member hovers over or focuses the duration label
- **THEN** its tooltip shows `19:03.11`, rounded to hundredths, with an hours field for durations of one hour or more after rounding

### Requirement: Run status

Local runs SHALL show when they aren't uploaded or how far their upload has progressed. In the desktop app, runs already in storage MUST show whether they're on this computer, meaning the logs opening them opens are in the sync folder, or only in Cloud, like files in a cloud drive. The web app MUST NOT show a status for runs already in storage, since it opens every run from Cloud.

#### Scenario: Back home after an event

- **GIVEN** a laptop opened CAPH Q18 from storage, and its HOOT logs are only in storage
- **AND** CAPH Q19 is only in storage
- **WHEN** the user opens the Logs page in the desktop app
- **THEN** CAPH Q18 shows it's on this computer, and CAPH Q19 shows it's in Cloud

### Requirement: Select runs

Members SHALL be able to select one run, a range, or all search results. With a mouse, a run's checkbox and menu MUST only show while the run is hovered or focused, or while any run is selected. Without one, they MUST always show. The table header SHALL offer actions for the selection: save to this computer, fill in details, and remove missing files. Changing the search MUST clear the selection and its range anchor.

#### Scenario: Toggle a run without opening it

- **WHEN** a member Command-clicks or Ctrl-clicks a run
- **THEN** that run's selection toggles without opening it or changing the other selected runs

#### Scenario: Select a range across days

- **GIVEN** a member checked a run's checkbox
- **WHEN** they Shift-click a run on another day
- **THEN** both runs and all intervening runs in expanded sections are selected, even if some are scrolled out of view

#### Scenario: Save an event's matches

- **GIVEN** the runs table is searched for CAPH
- **WHEN** a member presses Command+A on macOS or Ctrl+A elsewhere while not editing text
- **THEN** Studio selects every matching run and offers to save the selected runs to this computer

### Requirement: Search and filter runs

The runs table SHALL have a search field matching event, match, date, and file names, and filters for event, kind of run (qualification, elimination, practice match, or other), runs with video, runs with missing files, and runs missing details.

#### Scenario: Suggest exact filters while typing

- **WHEN** the user types part of an event name or run kind in the search field
- **THEN** the search offers matching event and kind filters alongside the free-text search
- **AND** choosing a suggestion filters runs to that exact event or kind

#### Scenario: Find a match

- **WHEN** the user types `q18` in the search field
- **THEN** the runs table only shows CAPH Q18 and other runs matching it

### Requirement: Filter team logs on iOS and Android

Team logs SHALL have filters for event and kind of run, which work together with the search. Filters for video, missing files and missing details MUST only be in the runs table, since they find runs for work the mobile apps leave to computers.

#### Scenario: Find an event's practice matches on a phone

- **GIVEN** Team logs shows runs from CAPH and CASJ, with older days collapsed
- **WHEN** the user filters by the CAPH event and practice matches
- **THEN** only CAPH's practice matches show, including ones from collapsed days
- **AND** clearing the filters shows every run, with the same days collapsed

### Requirement: Open a run

Studio SHALL open a run's robot logs as separate sources. It MUST NOT open or download supplementary logs unless no robot log is available, in which case it MUST open them instead. Local logs MUST open from the sync folder. Logs opened from storage MUST NOT be added to recent logs.

#### Scenario: Local and stored copies

- **GIVEN** a local log matches exactly one team file by name
- **WHEN** a member opens the run
- **THEN** Studio opens the largest reachable copy, preferring the local file on ties

#### Scenario: Ambiguous filename

- **WHEN** two team files share a local log's name
- **THEN** Studio keeps the local log separate from both files

#### Scenario: Open a run with HOOT logs

- **GIVEN** CAPH Q18 is only in storage, with a robot log and HOOT logs from the roboRIO's CAN bus and a CANivore
- **WHEN** the user clicks it in the runs table
- **THEN** the workspace shows its robot log loading
- **AND** its HOOT logs aren't downloaded

#### Scenario: Compare two matches

- **GIVEN** CAPH Q17 is open
- **WHEN** the user opens CAPH Q18 from the runs table
- **THEN** both runs' logs are open, lined up with each other

### Requirement: Opening progress

Opening a run SHALL add its logs to the source list right away, loading, before they're read or downloaded (see the data-sources spec's show logs as they open), and the Logs page MUST switch to the workspace. Logs downloading from storage MUST show a toast with how much has downloaded when the storage reports it.

#### Scenario: Open a run from storage

- **GIVEN** CAPH Q18 is only in storage
- **WHEN** the user clicks it in the runs table
- **THEN** the workspace shows CAPH Q18 loading in the source list right away, and a toast shows how much of its robot log has downloaded

#### Scenario: Open a synced run from the robot's squares

- **GIVEN** CAPH Q18 is in the sync folder
- **WHEN** the user clicks its square on the Logs page
- **THEN** the workspace shows CAPH Q18 loading in the source list right away, before its log is read

### Requirement: Open a run's other logs

The run's menu SHALL offer to open it with all its logs, or any one of them, and Option-clicking or Alt-clicking the run MUST open all its logs. Logs that are already open MUST NOT open again (see the data-sources spec's other logs from a run). In the iOS and Android apps, the run's menu in Team logs MUST offer the same choices.

#### Scenario: Need motor data

- **GIVEN** CAPH Q18's robot log is open
- **WHEN** the user opens CAPH Q18 with all its logs from its menu
- **THEN** its HOOT logs download and open, and its robot log isn't opened again

### Requirement: Keep opened runs

The desktop app SHALL keep logs it downloads to open a run in the run's folder in the sync folder, like a cloud drive keeps files it opens, so the run opens without internet afterward. They MUST count toward the storage limit like synced logs (see the log-sync spec), and logs that don't fit under it MUST open without being kept. The web app MUST NOT keep logs it opens.

#### Scenario: Open a match again later

- **GIVEN** the user opened CAPH Q18 from storage in the desktop app, then closed Studio
- **WHEN** they open CAPH Q18 again without internet
- **THEN** its robot log opens from the sync folder

#### Scenario: Open a run in the web app

- **GIVEN** CAPH Q18 is in storage
- **WHEN** the user opens it in the web app twice, closing it between
- **THEN** its robot log downloads both times

### Requirement: Files

The Logs page SHALL have a Files view of the folders and files in the team's storage, where members can browse, upload files to any folder, create folders, rename, move, and delete (see Every member can change storage). It MUST only be offered while the team's storage is connected, and MUST NOT show the `.doglog` folder (see the cloud-api spec's team API key).

#### Scenario: Move a misplaced log

- **GIVEN** a log was uploaded to the wrong run
- **WHEN** a member drags it to the right run's folder in Files
- **THEN** the log moves there, and the runs table shows it in the right run

### Requirement: Team logs on iOS and Android

The iOS and Android apps SHALL let members browse, search, open and download the team's logs, copy links to them, and upload logs. They MUST NOT create folders, rename, move or delete files in storage, or upload videos. People on phones mostly look at logs beside the robot, while organizing storage changes files for the whole team and suits a larger screen. Team logs MUST list only runs with a log the app can open.

#### Scenario: Look for a misplaced log on a phone

- **GIVEN** a log was uploaded to the wrong run's folder
- **WHEN** a member finds it in Files on iOS or Android
- **THEN** they can open it, download it, or copy its link
- **AND** the app doesn't offer to rename, move or delete it, which they can do in the web or desktop app

#### Scenario: Choose what to upload on a phone

- **WHEN** a member with write access uploads from iOS or Android
- **THEN** logs upload to the run folders their file names call for, and videos aren't accepted

### Requirement: Browse folders

When browsing without a search on web, desktop, iOS and Android, Files SHALL show only the current folder's immediate children, with folders before files and each group in descending numeric name order. Users MUST be able to enter a folder and return to its parent.

#### Scenario: Browse a team's nested runs

- **GIVEN** the team has logs in `2026` and `2027`, including `2027/CAPH/Q2` and `2027/CAPH/Q10`, and a file named `root.wpilog` at the root
- **WHEN** a member opens Files
- **THEN** they see `2027`, `2026` and `root.wpilog` at the root
- **WHEN** they open `2027`, then `CAPH`
- **THEN** they see `Q10` before `Q2`
- **AND** opening `Q2` and going back returns to the contents of `CAPH`

### Requirement: Find and open logs in Files

Files SHALL search paths relative to the current folder, including its subfolders, without regard to case. Results MUST show enough of each path to distinguish files with the same name. Clearing the search MUST restore the current folder. Opening a log from Files MUST open only that log, using the selected path. Search MUST preserve the user's storage permissions.

#### Scenario: Find a robot log by name

- **GIVEN** `CAPH/Q12`, `CAPH/Q13` and `CASJ/Q13` each contain `robot.wpilog`
- **WHEN** a member searches for "Robot" in `CAPH`
- **THEN** the results distinguish the two CAPH logs and omit the CASJ log
- **WHEN** the member opens the Q13 result with no log open
- **THEN** Studio opens `CAPH/Q13/robot.wpilog` alone

#### Scenario: Search a read-only archive on a computer

- **GIVEN** a member can read the team's storage but can't change it
- **WHEN** they search for a log in Files
- **THEN** they can open the log but can't rename, move or delete it
- **WHEN** they clear the search
- **THEN** Files shows the same folder they searched from

### Requirement: Save runs to this computer

Members SHALL be able to save the logs of one run or many from storage, without videos, to view offline. The desktop app MUST save them to the run's folder in the sync folder, where they count toward the storage limit like synced logs (see the log-sync spec), and the web app MUST download them. Saving MUST show its progress, let the member stop it, and save details Cloud doesn't have.

#### Scenario: Review matches on the bus

- **GIVEN** CAPH Q17 and Q18 are only in storage
- **WHEN** a member selects both runs in the runs table and saves them to their laptop in the desktop app
- **THEN** the runs open without internet

#### Scenario: Save from the web app

- **WHEN** a member saves CAPH Q18 in the web app
- **THEN** the browser downloads its logs, without its videos

#### Scenario: Storage limit is full

- **GIVEN** the storage limit is 20 GB, and the sync folder has 20 GB of logs newer than CAPH Q18
- **WHEN** a member saves CAPH Q18 in the desktop app
- **THEN** Studio doesn't save it, and says it doesn't fit under the storage limit

### Requirement: Link to a run

Members SHALL be able to copy a link to a run in Cloud from its menu. The link MUST name the run's ID in Cloud, followed by its match or start time, ex. `https://doglog.studio/runs/<id>/CAPH-Q18`, so it keeps working after its files move. Opening it SHALL open the run like the runs table does. Signed-out users MUST sign in first, and a link to a run removed from Cloud or from another team MUST say it couldn't be opened.

#### Scenario: Share a match with a teammate

- **GIVEN** CAPH Q18 is in Cloud
- **WHEN** a member copies its link and a teammate opens it
- **THEN** the teammate's Studio opens CAPH Q18's logs

#### Scenario: Link to a run whose files moved

- **GIVEN** a member copied CAPH Q18's link
- **WHEN** its files are moved to another folder, and a teammate opens the link
- **THEN** the teammate's Studio opens CAPH Q18's logs from their new folder

#### Scenario: Run only on this computer

- **GIVEN** CAPH Q19 was synced but isn't uploaded yet
- **THEN** its menu doesn't offer to copy a link

#### Scenario: Share a run from a phone

- **WHEN** a member copies CAPH Q18's link from its menu in Team logs on iOS or Android
- **THEN** it's the same link the web and desktop apps copy

### Requirement: Link to a file or folder

Members SHALL be able to copy file and folder links from menus in Files. The link MUST name its path relative to the root folder, ex. `https://doglog.studio/logs/2027/CAPH/Q18/stands.mp4`, without credentials. Opening a link to a log SHALL open only that log and offer the rest of its run in the source list, and a link to anything else SHALL show its folder in Files. Signed-out users MUST sign in first, and a link to something moved, deleted, or from another team MUST say it couldn't be opened.

#### Scenario: Link to a video

- **WHEN** a teammate opens a link to `2027/CAPH/Q18/stands.mp4`
- **THEN** Files shows the `2027/CAPH/Q18` folder

### Requirement: Upload logs and videos

Members SHALL be able to upload logs and videos by dropping them on the runs table or choosing them. Logs MUST upload without asking, to the run folder their file names call for. For a video, Studio MUST suggest the run whose log was enabled when it was recorded, from its capture time, and start its sync from that time, which the user MUST confirm or change. When no run fits clearly, the video MUST go in Unsorted. Linking a video in Unsorted to a run later MUST move it into the run's folder.

#### Scenario: Upload a stands video

- **GIVEN** a member recorded CAPH Q18 from the stands on their phone
- **WHEN** they drop the video on the runs table
- **THEN** Studio suggests CAPH Q18, and uploads it there once they confirm

#### Scenario: Video from an unknown time

- **GIVEN** a video file with no capture time
- **WHEN** a member uploads it without choosing a run
- **THEN** it goes in that day's Unsorted folder

### Requirement: Resume uploads

Uploads SHALL send big files in parts, so an upload that stops, ex. from losing the connection, continues from the last part sent instead of starting over. The desktop app MUST continue uploads after Studio restarts, and the web app MUST continue them while the page stays open.

#### Scenario: Wi-Fi drops

- **GIVEN** a 600 MB video is 70% uploaded
- **WHEN** the connection drops and comes back
- **THEN** the upload continues from about 70%

### Requirement: Export runs

Admins SHALL be able to download, from the Cloud page, one JSON file with everything Cloud has about the team's runs: their files' paths, run details, and videos' cameras, sync, and YouTube links. The file MUST name the version of its format, so other tools can read it. Studio MUST NOT offer to import it.

#### Scenario: Keep the archive without Cloud

- **GIVEN** a team is leaving Cloud
- **WHEN** an admin exports the team's runs
- **THEN** the downloaded file has the sync of every video in storage, by its path

### Requirement: Discover team log formats

Studio SHALL discover recordings by team and managed extension suffixes. Listings MUST NOT execute parsers or read file contents. Local and development versions MUST NOT affect shared discovery. Custom files SHALL be supplementary and follow filename grouping rules. Unknown names SHALL form standalone runs by basename within their folder. After opening a recording, Studio MAY enrich shared details with validated start time, duration, team, event, match and enabled periods.

#### Scenario: Open a custom recording alone

- **WHEN** a user opens a custom recording directly or opens a run containing only that file
- **THEN** Studio opens it without requiring a robot log

#### Scenario: A client lacks a parser

- **WHEN** a client lacks parser support or a team removes its extension
- **THEN** existing recordings and metadata remain visible with an explanation if opening is unavailable
- **AND** reconciliation checks known paths against the full listing before declaring files missing
- **AND** removing the team extension stops discovery of new files unique to its suffixes
