# team-secret Specification

## Purpose

Define what Cloud can read about a team, and how a team that doesn't want Cloud to read its dashboards keeps them private. By default Cloud can read a team's dashboards and storage credentials, so joining a team or adding a device only takes signing in. A team that turns on end-to-end encryption encrypts them with a team secret that only its members' devices hold. Logs and videos stay in the team's storage either way, and Cloud never receives what's in them (see the log-storage spec).

## Requirements

### Requirement: What Cloud can read

With end-to-end encryption off, Cloud SHALL keep the team's Cloud dashboards, folders included, and its storage credentials readable. With it on, Studio MUST encrypt every dashboard edit and snapshot, names and layouts included, and the storage credentials with the team secret before sending them, and Cloud MUST NOT receive the secret or what it protects. Runs, members, invites, robot links, and display names stay readable in both modes. This assumes the user trusts the Studio code they run.

#### Scenario: Cloud operator inspects an encrypted team

- **GIVEN** a team with end-to-end encryption on syncs a dashboard named `Turret` with entry `/Turret/Angle`, inside a folder named `Shooter`
- **WHEN** an operator inspects the sync traffic, database, backups, or diagnostics without changing Studio's code
- **THEN** they cannot read the dashboard, folder, or entry names, the layout, or the storage credentials
- **AND** they can read the team's runs and file paths

#### Scenario: Support looks at a dashboard

- **GIVEN** a team with end-to-end encryption off reports a broken dashboard
- **WHEN** DogLog support opens it from Cloud
- **THEN** they can read the whole dashboard

### Requirement: Agents through Cloud

With end-to-end encryption off, Cloud SHALL use the storage credentials to sign download links for agents connected to its hosted MCP server. With it on, that server MUST NOT reach the team's dashboards, robot projects, invite links, storage connection, or download links (see the cloud-mcp spec). Cloud MUST NOT accept a team secret from an agent, and no agent MUST be able to change end-to-end encryption or replace the secret.

#### Scenario: Agent asks for an encrypted team's dashboards

- **GIVEN** a team with end-to-end encryption on
- **WHEN** a member's agent connects to Cloud's hosted MCP server
- **THEN** it can list the team's runs, but not its dashboards or download links

### Requirement: Agents in Studio

Studio's own agent commands SHALL keep the team secret from an invite link on the device, as opening the link does, and show an encrypted team's invite link to the user instead of returning it (see the agent-control spec).

#### Scenario: Agent asks for an encrypted team's invite link in Studio

- **GIVEN** a team with end-to-end encryption on
- **WHEN** an admin's agent calls `invite_create` through Studio
- **THEN** Studio shows the invite link on its Cloud page, and the agent is told it did, without the link

### Requirement: Cloud robot projects

Cloud robot projects' configs and their models' paths SHALL be kept like dashboards: readable with end-to-end encryption off, and encrypted with the team secret with it on, including when it's turned on or off or the secret is replaced. Their models stay in the team's storage, which Studio doesn't encrypt, like logs. Replacing the secret when nobody has it MUST delete the team's Cloud robot projects, but not their models in the storage.

#### Scenario: Unreleased robot

- **GIVEN** a team with end-to-end encryption on shares a robot named "Secret Climber" with a part named `Hook`
- **WHEN** an operator inspects Cloud's database
- **THEN** they cannot read the robot's name, its parts, or its models' paths

### Requirement: End-to-end encryption setting

The Team section of the Cloud page SHALL have an End-to-end encryption switch, off for new teams, and creating a team MUST NOT ask about it. Every member SHALL see whether it's on, with one sentence under it saying what Cloud can read, but only admins MUST be able to change it. Changing it MUST need a live Cloud connection. Studio MUST NOT call the team secret anything but end-to-end encryption in the UI.

#### Scenario: A member checks what Cloud can read

- **GIVEN** a team with end-to-end encryption on
- **WHEN** a member who isn't an admin opens the Cloud page
- **THEN** they see that it's on and that Cloud can only read the team's runs, but they can't turn it off

### Requirement: Compare the modes before changing

Turning the switch on or off SHALL open a dialog that compares the two modes side by side before anything changes. It MUST have a row for each of logs and videos, runs, dashboards, and storage credentials, saying whether Cloud can read it in each mode. Below those, rows MUST cover what each mode means for adding a teammate, adding your own device, signing out, losing every device and link, getting help from DogLog support, and who you trust. The dialog MUST NOT recommend the desktop app.

#### Scenario: An admin considers turning it on

- **GIVEN** a team with end-to-end encryption off
- **WHEN** an admin turns the switch on
- **THEN** a dialog shows that Cloud can't read logs and videos in either mode, can read runs in both, and can read dashboards and storage credentials only with it off
- **AND** it says that with it on, a new device needs a link from another device, and that if every device and link is lost, the dashboards and storage connection are gone and support can't recover them
- **AND** nothing changes until the admin confirms

### Requirement: Turn on end-to-end encryption

Turning end-to-end encryption on SHALL make a new team secret on the admin's device, replace every Cloud dashboard and the storage credentials with copies encrypted with it, and remove the readable copies from Cloud. It MUST revoke every invite link. Since Cloud could already read the storage credentials, Studio MUST then offer Replace credentials (see the log-storage spec), saying the old credentials may be known to Cloud. The admin MAY skip it.

#### Scenario: Skip replacing the credentials

- **GIVEN** an admin turns on end-to-end encryption for a team with storage connected
- **WHEN** Studio offers to replace the storage credentials and the admin skips it
- **THEN** end-to-end encryption stays on with the existing credentials, encrypted

#### Scenario: Invite links after turning it on

- **GIVEN** an admin posted the team's invite link before turning on end-to-end encryption
- **WHEN** someone opens that link after
- **THEN** Studio says the link is no longer valid and to ask an admin for a new one

### Requirement: Turn off end-to-end encryption

An admin whose device has the team secret SHALL be able to turn end-to-end encryption off, which replaces every Cloud dashboard and the storage credentials with readable copies. Devices MUST then delete the team secret. Invite links MUST keep working. An admin whose device doesn't have the secret MUST be told to open a link with it first, or to replace the team secret.

#### Scenario: Turn it off

- **GIVEN** a team with end-to-end encryption on
- **WHEN** an admin turns it off and confirms
- **THEN** members' devices without the team secret can open the team's dashboards and storage after signing in

### Requirement: Invite links carry the team secret

With end-to-end encryption on, the team's invite link SHALL carry the team secret in the part of the URL browsers don't send to the server, so one link both joins the team and gives the device the secret. In both modes, joining MUST finish right away without a teammate's device online. A device without the secret MUST NOT offer to copy the invite link, and MUST say it needs the secret first.

#### Scenario: Join an encrypted team

- **GIVEN** a team with end-to-end encryption on and no other member online
- **WHEN** a signed-in user without a team opens its invite link and joins
- **THEN** they can open the team's dashboards and storage right away
- **AND** Cloud never receives the team secret

### Requirement: Add a device

With end-to-end encryption on, any member whose device has the team secret SHALL be able to show an Add a device link and its QR code from the Cloud page. The link MUST carry the team secret and no invite, and give the secret only to a device signed in to a member of the team. It MUST keep working until the team secret is replaced.

#### Scenario: Sign in on a new laptop

- **GIVEN** a member of a team with end-to-end encryption on signs in on a new laptop
- **WHEN** they scan the Add a device QR code shown on their phone
- **THEN** the laptop can open the team's dashboards and storage

#### Scenario: Open a device link without being a member

- **GIVEN** someone who isn't a member of the team gets its Add a device link
- **WHEN** they open it
- **THEN** Studio says the link only works for members of the team and keeps nothing from it

### Requirement: A device without the team secret

With end-to-end encryption on, a member's device without the team secret SHALL say on the Cloud and Logs pages to open an Add a device link or the team's invite link, instead of syncing dashboards or showing storage or runs. Dashboards already on the device MUST stay and merge once it has the secret. Robot log sync MUST keep working. Studio MUST NOT ask to compare codes or request the secret on its own.

#### Scenario: Open Logs before adding the device

- **GIVEN** a member signed in on a device without the team secret
- **WHEN** they open the Logs page
- **THEN** Studio says to add the device with a link from another device or the team's invite link

### Requirement: Open team links in Studio

The mobile apps SHALL handle verified Cloud links, keeping the invite and encryption key through sign-in. Desktop browsers SHALL offer to open the link in Studio or continue in the browser. The desktop handoff SHALL use `doglog://cloud` with the invite in the query and the encryption key in the fragment when present. It MUST leave the clipboard unchanged.

#### Scenario: Add the desktop app

- **GIVEN** a member opens an Add a device link in a desktop browser
- **WHEN** they choose Open in desktop app
- **THEN** Studio opens Cloud and checks the key without asking them to paste anything

#### Scenario: Open an invite on a phone

- **WHEN** a signed-out user opens a team invite in the app and signs in
- **THEN** Studio shows the invitation and waits for them to join before saving the key

### Requirement: Team secret on the device

Studio SHALL keep the team secret on the device, so Cloud dashboards and storage open offline and without prompts. Signing out or leaving the team MUST delete it from the device.

#### Scenario: Sign back in on a shared laptop

- **GIVEN** a member of a team with end-to-end encryption on signed out of a shared laptop
- **WHEN** they sign in on it again
- **THEN** Studio asks them to open an Add a device link or the team's invite link before showing the dashboards

### Requirement: Removing a member keeps the team secret

Removing a member SHALL NOT change the team secret. Cloud MUST stop giving them the team's dashboards and storage connection and refuse their edits (see the shared-dashboards spec's remove a member). A removed member who kept the secret could read what Cloud stores only if they also got it from Cloud, so admins who think the secret leaked SHALL replace it.

#### Scenario: Remove a member

- **GIVEN** a team with end-to-end encryption on
- **WHEN** an admin removes a member
- **THEN** the other members' devices keep working without opening a new link

### Requirement: Replace the team secret

With end-to-end encryption on, admins SHALL be able to replace the team secret from the Cloud page. Replacing it from a device with the current secret MUST make a new secret, replace every Cloud dashboard and the storage credentials with copies encrypted with it, and revoke every invite link. Every other device MUST then open a new invite link or Add a device link.

#### Scenario: Replace after a leak

- **GIVEN** an admin thinks the team's Add a device link was posted publicly
- **WHEN** they replace the team secret
- **THEN** the leaked link no longer gives the secret, and members' other devices ask for a new link

### Requirement: Nobody has the team secret

When no admin's device has the team secret, replacing it SHALL still be possible. Studio MUST warn that it deletes the team's Cloud dashboards and storage connection, but not its runs, and that DogLog support can't recover them. A device with its own copies of the deleted dashboards MUST upload them again once it has the new secret.

#### Scenario: Every device was lost

- **GIVEN** no member's device or link has the team secret anymore
- **WHEN** an admin replaces it
- **THEN** the team's Cloud dashboards and storage connection are deleted, and its runs stay
- **AND** the admin can share new links and connect storage again

#### Scenario: A member kept a copy

- **GIVEN** the team secret was replaced because nobody had it
- **WHEN** a member whose device still has copies of the team's dashboards opens the new Add a device link
- **THEN** those dashboards sync to Cloud again under the new secret

### Requirement: Edits across a change

Cloud MUST refuse dashboard edits made under an earlier mode or team secret. Studio MUST keep them on the device and merge them once it can sync under the current mode: right away when encryption was turned off, or once the device opens a new link when it was turned on or the secret replaced.

#### Scenario: Edit offline while an admin turns it on

- **GIVEN** a member edits a Cloud dashboard offline
- **WHEN** an admin turns on end-to-end encryption, and the member reconnects
- **THEN** Studio keeps the edit on the device and asks for an Add a device link or the new invite link
- **AND** once the member opens one, the edit merges with the team's dashboard
