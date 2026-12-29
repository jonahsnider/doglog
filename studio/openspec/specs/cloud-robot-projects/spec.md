# cloud-robot-projects Specification

## Purpose

Define how a Cloud team shares robot projects, so every member's Studio draws the team's robots without cloning the robot code, including on phones. A Cloud robot project is one robot config kept in Cloud, with the models it uses kept in the team's storage (see the log-storage spec). Robot projects added from a folder on the device keep working as the widget-robot spec describes.

## Requirements

### Requirement: Share a robot project

Any member SHALL be able to share a robot project added on their device with their team from its row in Settings ("Share with team"), which needs a live Cloud connection. Sharing MUST send the project's `doglog.jsonc` or `doglog.json` and only the models its robots use, at the same paths in the project. Projects without one MUST NOT be offered for sharing. Sharing MUST be refused when the config isn't valid or a model it uses is missing, naming the file.

#### Scenario: Share the robot code's project

- **GIVEN** a member added robot code with `doglog.jsonc` naming "581 2026" with `cad/robot.glb`, next to `build.gradle` and `src/`
- **WHEN** they press Share with team on its row in Settings
- **THEN** the team's Cloud has the config and `cad/robot.glb`, and nothing else from the folder
- **AND** every member's Studio can pick "581 2026"

#### Scenario: Share a project with a broken config

- **GIVEN** a project whose `doglog.jsonc` names a model that isn't in its folder
- **WHEN** the member shares it
- **THEN** nothing is sent, and Studio names the missing model

### Requirement: Only upload when asked

Studio SHALL change a Cloud robot project only when someone presses a button to, ex. Share with team, Upload to Cloud, Upload model, or Save in the Robot editor. It MUST NOT watch an added project's folder and upload its changes on its own.

#### Scenario: Edit the robot code's config

- **GIVEN** a member shared their robot code's project
- **WHEN** they rename a device in `doglog.jsonc` in a text editor
- **THEN** their own Studio uses the new name, and the team's Cloud copy stays as it was until they upload it

### Requirement: One Cloud project per robot name

Sharing a project SHALL replace the team's Cloud project that has any of its robots' names, the same as adding a folder again replaces its robots. Every robot in the team's Cloud projects MUST have a different name, and saving a Cloud project whose robot is named like another Cloud project's MUST be refused, naming the robot.

#### Scenario: Two members share the same robot code

- **GIVEN** two members cloned the same robot code, and one shared its project
- **WHEN** the other shares it after changing a part's pivot
- **THEN** the team still has one Cloud project, with the new pivot

### Requirement: Where Cloud projects are kept

Cloud SHALL keep each Cloud project's config as written, comments included, up to 900 KB, and its models' paths, sizes, and contents' hashes. The models MUST be kept in the team's storage, in `robots/<project>/` inside the root folder at their paths in the project, ex. `robots/robot-2026/cad/robot.glb`, so Cloud never keeps or serves them.

#### Scenario: Look in the bucket

- **GIVEN** a team shared a project with `cad/robot.glb` from its `robot-2026` folder
- **WHEN** an admin opens the team's bucket in the provider's console
- **THEN** the model is at `robots/robot-2026/cad/robot.glb` in the root folder

### Requirement: Cloud project folder

A Cloud project's folder in the team's storage SHALL be named when the project is first shared, after the shared folder or, for a project made in Cloud, its first robot, with `-2`, `-3`, and so on added when it's taken. It MUST NOT change afterwards, ex. when robots are renamed.

#### Scenario: Rename a robot

- **GIVEN** the Cloud project kept in `robots/robot-2026/`
- **WHEN** a member renames its robot to "581 2027" and saves
- **THEN** its models stay in `robots/robot-2026/`

### Requirement: Cloud projects without models

A team without storage, or a member whose device can't reach it, SHALL still be able to share a project's config. Its robots' device names, dimensions, and parts MUST work for every member, and a robot widget showing one of its robots MUST draw the swerve drivebase with a note saying the models need the team's storage, or the desktop app when the storage needs it (see the log-storage spec's storage the web app can't reach). Sharing again once the storage can be reached MUST add the models.

#### Scenario: Team without storage

- **GIVEN** a team that hasn't set up storage
- **WHEN** a member shares a project
- **THEN** every member's Studio names the robot's CAN devices in HOOT logs
- **AND** its robot widgets draw the swerve drivebase, with a note that the robot's models need the team's storage

#### Scenario: SFTP storage on a phone

- **GIVEN** a team whose storage is an SFTP server
- **WHEN** a member opens a dashboard with a Cloud robot on their phone, without the model on the phone
- **THEN** the swerve drivebase is drawn, with a note that the robot's models need the desktop app

### Requirement: Upload order

Sharing or updating a project SHALL upload its changed models before its config, showing their progress, and continue an interrupted model upload where it stopped. When an upload fails, the Cloud project MUST keep its previous config.

#### Scenario: Lose Wi-Fi while updating

- **GIVEN** a member updates a Cloud project with a new 80 MB model
- **WHEN** their Wi-Fi drops halfway through the model
- **THEN** teammates still see the previous config
- **WHEN** they update it again
- **THEN** the model continues from where it stopped

### Requirement: Load Cloud projects on every device

Every member's Studio SHALL load the team's Cloud projects on its own, with no setup beyond joining the team, and keep them up to date as they change. Studio MUST download every Cloud project's models in the background, phones included, and keep them on the device, so Cloud robots are drawn offline. A model MUST only be downloaded again when its contents change.

#### Scenario: Join a team

- **GIVEN** a team with a shared Cloud project
- **WHEN** a new member joins from an invite link on their phone
- **THEN** its robots are in every robot widget's Robot option, and their models download without them doing anything

#### Scenario: Competition Wi-Fi

- **GIVEN** a laptop that loaded the team's Cloud projects at the shop
- **WHEN** it opens a dashboard with a Cloud robot at an event without internet
- **THEN** the robot is drawn

### Requirement: Local projects first

When a robot in an added project has the same name as one in a Cloud project, Studio SHALL use the added project's on that device. The Robot option and the field widget's robot choices MUST show Cloud robots with a cloud icon, and only show a robot's added project when both have it.

#### Scenario: Iterate on the robot code

- **GIVEN** the team's Cloud project has "581 2026", and a member also added their robot code with "581 2026"
- **WHEN** they change a pivot in their robot code
- **THEN** their robot widgets draw the new pivot
- **AND** the Robot option lists "581 2026" once, without a cloud icon

### Requirement: Cloud projects in Settings

Settings SHALL list the team's Cloud projects with the projects added on the device, with a cloud icon, the project's name, and its robots' names, including Cloud projects whose robots the device uses from added projects. On web and desktop, a Cloud project's row MUST offer to edit its robots where the Robot editor is available and to remove the project from Cloud. An added project's row MUST offer Share with team when no Cloud project has its robots.

#### Scenario: Signed out

- **GIVEN** a user who isn't in a Cloud team
- **WHEN** they open Settings
- **THEN** only the projects added on the device are listed, without Share with team

### Requirement: Cloud projects in native Settings

The native iOS and Android apps SHALL show the current team's projects and robot names in Settings. The list is read-only so members can check which robots are available at an event while changes to shared models and team storage stay on computers. The apps MUST hide the section when there are no projects to show.

#### Scenario: Change teams on a phone

- **GIVEN** Settings lists the first team's Cloud projects
- **WHEN** the member switches to a different team
- **THEN** the first team's projects disappear before the new team's list loads
- **AND** signing out hides the Robot projects section

### Requirement: Differences from Cloud

When an added project's config or models differ from Cloud, Settings SHALL indicate the difference and offer Upload to Cloud, which replaces the Cloud project as sharing does. Writable folders MUST also offer Save to folder. After confirmation, Studio MUST write the Cloud config to the folder's `doglog.jsonc` or `doglog.json` and download missing or changed models. Studio MUST recheck differences when it reads projects, including on focus.

#### Scenario: A teammate edited the Cloud project

- **GIVEN** a member's added project and the team's Cloud project were the same
- **WHEN** a teammate changes a part's limits in the Cloud project from their laptop
- **THEN** the member's row says it differs from Cloud
- **WHEN** they press Save to folder and confirm
- **THEN** their `doglog.jsonc` has the new limits, ready to commit

### Requirement: Edit Cloud robots

The [Robot editor](../robot-editor/spec.md) SHALL edit Cloud projects' robots as it edits added projects', saving to the Cloud project instead of a file. Save MUST need a live Cloud connection, and while offline MUST keep the changes and say they can be saved once Studio reconnects. When someone saved the Cloud project since the editor opened it, Save MUST ask before replacing their changes.

#### Scenario: Two members edit at once

- **GIVEN** two members open the same Cloud robot in the Robot editor
- **WHEN** one saves, then the other saves
- **THEN** the second is asked whether to replace the first one's changes

### Requirement: Which copy the editor opens

Edit robots on a Cloud project's row SHALL open its robots even when added projects have the same names, and editing from a widget MUST open the copy it draws. The editor MUST show a cloud icon while it edits a Cloud project.

#### Scenario: Edit the Cloud copy

- **GIVEN** a member who added robot code with "581 2026", which the team also has in Cloud
- **WHEN** they press Edit robots on the Cloud project's row in Settings
- **THEN** the Robot editor opens the Cloud project's "581 2026", with a cloud icon

### Requirement: Models in Cloud projects

The Robot editor's model picker SHALL list a Cloud project's models without listing the storage, and MUST offer "Upload model…" to upload a `.glb` from the device to the project. A model MUST stay in the storage until it's removed with "Remove model…", which only offers models no robot uses, or its project is removed from Cloud. Where the device can't reach the team's storage, uploading and compressing MUST say why instead.

#### Scenario: Add a model for the practice robot

- **GIVEN** a Cloud project with "581 2026"
- **WHEN** a member picks Upload model… in the model picker and chooses `practice.glb`
- **THEN** the model picker lists `practice.glb`, and every member's Studio downloads it

### Requirement: Compress a Cloud robot's model

Compressing a Cloud project's model SHALL ask first, then replace it in the storage at the same path, only when the compressed model is smaller. Added projects' models MUST stay unchanged.

#### Scenario: Compress a Cloud robot's model

- **GIVEN** a Cloud robot using `cad/robot.glb`
- **WHEN** a member compresses the model in the Robot editor and confirms
- **THEN** `robots/<project>/cad/robot.glb` in the storage is the smaller model, and the robot's config is unchanged
- **AND** every member's Studio downloads the smaller model

### Requirement: Make a Cloud robot from a model

On web and desktop, Settings SHALL offer "New Cloud robot" to members outside the phone layout, which can start with a name alone or upload a `.glb` from the device and [set up a robot from it](../widget-robot/spec.md#requirement-set-up-a-robot-from-cad) in the Robot editor. Saving MUST create the Cloud project; leaving without saving MUST remove the uploaded model. In browsers that can't write to project folders, dropping a `.glb` on the window MUST offer the same.

#### Scenario: Set up a robot in Safari

- **GIVEN** a member using the web app in Safari, which can't write to project folders
- **WHEN** they drop `robot.glb` on the window and accept the offer
- **THEN** the Robot editor opens with a new robot using it
- **WHEN** they name it "581 2026" and save
- **THEN** the team has a Cloud project with "581 2026"

### Requirement: Remove from Cloud

Removing a Cloud project SHALL ask first, then remove it from Cloud and its folder from the team's storage. Every member's device MUST forget it and its models. When the storage can't be reached, the project MUST still be removed from Cloud, leaving its models in the storage's files.

#### Scenario: A robot widget shows a removed robot

- **GIVEN** a dashboard with a robot widget showing a Cloud robot
- **WHEN** a member removes its project from Cloud
- **THEN** every member's widget draws the swerve drivebase, or the robot from an added project with its name

### Requirement: Storage replaced

Replacing the team's storage with another bucket or server SHALL NOT move Cloud projects' models. Cloud robots whose models aren't in the new storage MUST say so, and uploading them again, ex. with Upload to Cloud, MUST fix it.

#### Scenario: Move to a new bucket

- **GIVEN** a Cloud project whose models are in the team's old bucket
- **WHEN** an admin connects a new bucket
- **THEN** its robot widgets on devices without the models say the model isn't in the team's storage

### Requirement: Leave the team

Signing out, leaving the team, or being removed from it SHALL remove the team's Cloud projects and their models from the device. Robot guests (see the shared-dashboards spec) MUST NOT get Cloud projects.

#### Scenario: Sign out

- **GIVEN** a device drawing a Cloud robot
- **WHEN** its user signs out of Cloud
- **THEN** robot widgets showing it draw the swerve drivebase, with a note that it isn't added on this device
