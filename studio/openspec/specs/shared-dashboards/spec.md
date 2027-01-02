# shared-dashboards Specification

## Purpose

Define how people edit shared dashboards together over the internet or through a robot. A team can sync dashboards through Cloud, with optional end-to-end encryption (see the team-secret spec), and share readable dashboards with guests on explicitly linked robots. Robot-only sharing works without Cloud or an account.

The systemcore spec describes a resident guest peer and direct collaboration during robot code outages. Hosted Studio uses that service for sharing and leaves Cloud connections and link management to regular clients.

## Requirements

### Requirement: Cloud accounts

Cloud accounts SHALL belong to individuals and work in the web and desktop apps. Users SHALL be able to delete their own Cloud account and edit the display name that teammates see. Display names need not be unique and MUST NOT be used to identify an account at sign-in. Signing in MUST NOT be required to use local dashboards or share dashboards on a robot without Cloud.

#### Scenario: Use Studio without a Cloud account

- **WHEN** a signed-out user opens Studio
- **THEN** they can use local dashboards and robot-only sharing without signing in

#### Scenario: Cloud loses its connection

- **GIVEN** a user has a linked Cloud account
- **WHEN** the connection stays down beyond a brief startup or network interruption
- **THEN** the sidebar's Cloud link shows whether Studio is offline or attempting to connect
- **AND** when the connection returns, the link briefly confirms it before returning to its usual appearance

### Requirement: Cloud sign-in methods

Studio SHALL offer Sign in with Apple, Sign in with Google, and passkey sign-in. A user MUST be able to create and use an account with only a passkey, without a username or an Apple, Google, school, or team-managed account. DogLog MUST NOT ask for, store, or reset account passwords.

#### Scenario: Create an account with just a passkey

- **GIVEN** a user has no Cloud account
- **WHEN** they create an account with a display name and a passkey
- **THEN** they can create and sign in to their Cloud account without connecting an identity provider

#### Scenario: Sign in with a saved passkey

- **GIVEN** a user has saved a passkey for their Cloud account
- **WHEN** they choose passkey sign-in and select that passkey
- **THEN** Studio signs them in to the account associated with the passkey without asking for a name

### Requirement: Team single sign-on

Cloud SHALL use OpenID Connect to authorize team membership on web, desktop, iOS, and Android. Users MUST sign in to their personal Cloud account first. Team SSO MUST NOT create accounts, change sign-in methods, or issue or revoke personal sessions. A team-specific SSO code selects the issuer, confidential client, and Cloud team ID. Editing the team's displayed number MUST NOT change this mapping. Existing SSO codes and callback URLs MUST remain valid.

#### Scenario: Configure SSO

- **WHEN** an admin opens Single sign-on in the Team section
- **THEN** Studio shows the callback URL during setup and accepts an issuer, client ID, client secret and consent preference
- **AND** Cloud requires a successful sign-in and token renewal with the proposed settings before the initiating admin can enable or update SSO
- **AND** testing does not change the active provider or the admin's membership
- **AND** other members see the connection status with disabled management controls
- **AND** Cloud never returns the stored client secret to Studio

#### Scenario: Disable or replace SSO

- **WHEN** an admin disables SSO or replaces its issuer or client ID
- **THEN** Cloud rejects unfinished sign-ins and stops renewing grants from the former connection
- **AND** those memberships end when their existing ID tokens expire
- **AND** rotating only the client secret preserves memberships

#### Scenario: Join through SSO

- **WHEN** a signed-in user without a team verifies membership through the team's provider
- **THEN** only the initiating account and app can complete verification
- **AND** Cloud grants member access and binds the issuer and subject to that membership
- **AND** encrypted teams still require the team secret to read encrypted data

#### Scenario: Switch to SSO

- **WHEN** an existing member switches to SSO and completes verification
- **THEN** Cloud keeps the same membership and makes access depend on the provider
- **AND** admins must step down before switching and SSO-managed members cannot become admins

#### Scenario: Leave or lose access

- **WHEN** the user leaves, an admin removes them, or Cloud cannot renew access before the ID token expires
- **THEN** Cloud removes the membership and its SSO grant
- **AND** the user stays signed in and can join or create another team without unlinking anything

### Requirement: Linked sign-in methods

A signed-in user SHALL be able to add passkeys and link Apple and Google to their account, so any of them signs in to the same account. Adding a passkey MUST NOT require an existing one. Users SHALL be able to see each passkey, remove passkeys, and unlink Apple and Google, but MUST NOT be able to remove their account's last way to sign in. An Apple or Google account that already signs in to a different Cloud account MUST NOT be linked, and that account MUST be unchanged.

#### Scenario: Link Google to a passkey account

- **GIVEN** a user created their account with a passkey
- **WHEN** they link Google from the Cloud page and later choose Sign in with Google
- **THEN** Studio signs them in to the same account

#### Scenario: Link an Apple or Google account used by another account

- **GIVEN** a Google account already signs in to a different Cloud account
- **WHEN** a user tries to link that Google account
- **THEN** Studio says it belongs to a different account and neither account changes

#### Scenario: Remove the last way to sign in

- **GIVEN** an account can only sign in with Google
- **WHEN** the user tries to unlink Google
- **THEN** Studio asks them to add another way to sign in first and Google stays linked

### Requirement: Desktop and iOS sign-in

The desktop and iOS apps SHALL sign in without leaving the app when the OS provides the chosen method, ex. passkeys on macOS and iOS. Otherwise, the desktop app SHALL open sign-in in the default browser and return the user to the app signed in, and the iOS app SHALL open it in a sign-in sheet over the app. A browser sign-in MUST only sign in the app that started it. Passkeys MUST work the same in the web, desktop, and iOS apps.

#### Scenario: Sign in with a passkey in the macOS app

- **GIVEN** a user created their account with a passkey in the web app
- **WHEN** they sign in with that passkey in the desktop app on macOS
- **THEN** they are signed in without a browser opening

#### Scenario: Sign in with Google in the desktop app

- **WHEN** a user chooses Sign in with Google in the desktop app
- **THEN** Google's sign-in opens in their default browser, and once they finish, the desktop app is signed in to that account

#### Scenario: Sign in with Apple on an iPhone

- **WHEN** a user chooses Sign in with Apple in the iOS app
- **THEN** Apple's sign-in opens in a sheet over Studio, and once they finish, the sheet closes and the iOS app is signed in to that account

### Requirement: Sign-in code

When the browser can't open the desktop app after signing in, the user MUST be able to paste a code from the browser into the app instead.

#### Scenario: Paste the sign-in code when the browser can't open the app

- **GIVEN** a user finished Google's sign-in in the browser, started from the desktop app
- **WHEN** they decline the browser's prompt to open the app, then copy the code it shows and paste it into the app
- **THEN** the desktop app is signed in to that account

### Requirement: Team membership

An account MUST belong to at most one team. When Cloud is available, Studio SHALL offer account and team management on the Cloud page in the sidebar. A signed-in user without a team SHALL be able to create a team there and become its first admin. Joining a team MUST require a valid invite. Accepting an invite MUST NOT switch the account's team. Studio MUST NOT offer a team picker; users switch accounts by signing out and back in on the Cloud page.

#### Scenario: Find Cloud settings

- **WHEN** a signed-in user opens the Cloud page
- **THEN** the Team section contains team creation, joining, membership, and end-to-end encryption controls as applicable
- **AND** the Collaboration section contains display name and invite links for admins
- **AND** the Account section contains sign-in methods, sign-out, and account deletion controls

#### Scenario: Open the Cloud page while signed out

- **WHEN** a signed-out user opens the Cloud page
- **THEN** Studio shows only a sign-in page with each way to sign in or create an account

#### Scenario: Start a team

- **GIVEN** the signed-in user does not belong to a team
- **WHEN** they create a team in Studio
- **THEN** they become its first admin

#### Scenario: Open an invite while already a member

- **GIVEN** the signed-in user already belongs to a team
- **WHEN** they try to join another team through an invite
- **THEN** they do not join the other team or leave their current one

### Requirement: Dashboard ownership and roles

Dashboards shared in Cloud SHALL belong to the team, not to the member who shared them. Every member MUST be able to see and edit every Cloud dashboard in their team. Only admins may manage other accounts' membership, invite links, and the team's storage connection (see the log-storage spec). A team MUST NOT have viewer roles or per-dashboard permissions.

#### Scenario: A dashboard's creator leaves

- **GIVEN** a member shared a tuning dashboard in Cloud
- **WHEN** that member leaves the team or deletes their account
- **THEN** the dashboard stays shared and the other members can still edit it

### Requirement: Change admin rights

Admins SHALL be able to promote members to admin and remove admin rights from themselves or another admin, as long as the team still has an admin. Losing admin rights does not end membership or change dashboard access.

#### Scenario: The last admin tries to step down

- **GIVEN** a team has one admin
- **WHEN** that admin tries to step down
- **THEN** they must make another member an admin first

### Requirement: Team defaults

Admins SHALL be able to set or clear team defaults on the Cloud page, which every member's Studio uses where the member hasn't set their own. The only team default is the team number, used for the robot connection. Other members MUST see the team defaults but not change them. Studio MUST keep using the last team defaults it received while offline, and MUST stop using them after signing out or leaving the team.

#### Scenario: A member connects with the team number

- **GIVEN** an admin set the team number to 581
- **AND** a member's robot connection setting is blank
- **WHEN** the member connects to the robot
- **THEN** Studio connects to the standard robot address for team 581

#### Scenario: A member uses an offseason team number

- **GIVEN** an admin set the team number to 581
- **WHEN** a member enters 9581 in their robot connection setting
- **THEN** that member's Studio connects to team 9581 while other members still connect to team 581

### Requirement: Leave or delete a team

A member SHALL be able to leave their team without deleting their account. Deleting an account MUST NOT delete dashboards owned by a team. Before leaving or deleting their account, the last admin MUST make another member an admin or, if alone, delete the team. An admin SHALL be able to delete the team and its Cloud dashboards only when they are its sole remaining member.

#### Scenario: Deletion is unavailable

- **WHEN** a signed-in user cannot delete their account or cannot delete the team they belong to
- **THEN** the corresponding delete action remains visible and disabled
- **AND** it explains why deletion is unavailable without opening a confirmation dialog

#### Scenario: The last admin tries to leave

- **GIVEN** a team has one admin and another member
- **WHEN** the admin tries to leave or delete their account
- **THEN** they must make another member an admin first

#### Scenario: Delete a team with no other members

- **GIVEN** the admin is the only member of a team
- **WHEN** they delete the team
- **THEN** its Cloud dashboards are deleted and the admin keeps their account without a team

### Requirement: Invite links

Each admin SHALL be able to create and revoke one reusable invite link with no expiration or use limit. A signed-in account without a team can join with a valid link right away, without another approval or a teammate online. Losing admin rights MUST invalidate the link permanently, even if its creator becomes an admin again. With end-to-end encryption on, the link also carries the team secret (see the team-secret spec).

#### Scenario: Reuse a team invite

- **GIVEN** an admin posts an invite link where the team can find it
- **WHEN** two signed-in accounts without a team use it at different times
- **THEN** both can join the team using the same link without a separate approval

#### Scenario: An invite's creator loses admin rights

- **GIVEN** an admin's invite link has not been revoked
- **WHEN** an account tries to use it after the creator loses admin rights, even if the creator has regained those rights
- **THEN** the account cannot join with that link

### Requirement: Remove a member

Admins SHALL be able to remove any other team member, including another admin. Leaving or removal SHALL end direct access to the team's Cloud dashboards. Cloud MUST reject edits made under an ended membership, even if the account rejoins. Ending membership cannot recall copies already received and MUST NOT block independent access as a robot guest. Former members can join again with a valid invite on the same terms as first-time members.

#### Scenario: Removed while offline

- **GIVEN** a member edits a cached Cloud dashboard while offline
- **WHEN** an admin removes them before Cloud receives the edit
- **THEN** the edit does not sync when the former member reconnects

#### Scenario: Removed while editing

- **GIVEN** a member has a Cloud dashboard open and connected
- **WHEN** an admin removes them
- **THEN** their Studio stops receiving the team's edits to it right away
- **AND** edits they make afterwards do not sync

#### Scenario: Rejoin with unsynced edits

- **GIVEN** an account has unsynced edits from before it was removed from the team
- **WHEN** the account rejoins with a valid invite
- **THEN** it can open and edit the team's current dashboards, but its old edits do not sync

### Requirement: Shared section

The sidebar SHALL list Cloud and robot-only dashboards once each in a single Shared section above device-only dashboards, like a browser's pinned tabs. The Shared section MUST accept dropped dashboards, folders, and panes for sharing. The empty space below the Dashboards section MUST accept drops into the device-only section, not Shared.

#### Scenario: No shared dashboards

- **GIVEN** sharing is available but there are no shared dashboards
- **WHEN** a user drags a dashboard or pane
- **THEN** the Shared section explains that dropping it there shares it

### Requirement: Shared heading

The Shared section's heading MUST only show while there are shared dashboards or something is being dragged that could be shared. It MUST show sync status (ex. "Synced with 581") while connected, "Disconnected" for 5 minutes after the last sharing connection drops, and no status otherwise.

#### Scenario: Data source on the same robot

- **GIVEN** the data source is connected to the robot shared dashboards are synced with
- **THEN** the Shared heading shows "Synced"

#### Scenario: Not connected

- **GIVEN** shared dashboards were syncing
- **WHEN** the last sharing connection drops
- **THEN** the Shared heading shows "Disconnected" for 5 minutes
- **AND** shared dashboards can still be edited, and the changes sync once connected

#### Scenario: Never connected

- **GIVEN** Studio has not connected to Cloud or a robot for sharing since opening
- **THEN** the Shared heading doesn't show a status

### Requirement: Synced order and folders

The order and folders of Cloud dashboards SHALL be the same for every member of the team, and those of robot-only dashboards the same for everyone sharing on that robot. Reordering, making, renaming, and moving folders SHALL sync like dashboard edits: in real time, while offline for Cloud members, and under the same membership, encryption, and sign-out rules as Cloud dashboard edits. Whether a folder is collapsed MUST stay on the device.

#### Scenario: A teammate reorders dashboards

- **GIVEN** two members have the same Cloud dashboards open in Shared
- **WHEN** one moves a dashboard into the "Tuning" folder
- **THEN** the other sees it in "Tuning" too
- **AND** the other's collapsed folders stay collapsed

#### Scenario: Organize while offline

- **GIVEN** a member moves two Cloud dashboards into a new "Week 1" folder while offline
- **WHEN** another member renames a different folder, then the first member reconnects
- **THEN** both members see "Week 1" holding the two dashboards and the renamed folder

### Requirement: Merge order and folder changes

Concurrent changes MUST merge without discarding independent changes. Each shared dashboard that isn't closed MUST be listed exactly once. Concurrent moves MUST NOT put a folder inside itself, and MUST NOT hide a folder or dashboard. A dashboard or folder moved into a folder that someone else closed or ungrouped at the same time MUST stay open, shown where that folder was.

#### Scenario: Move two folders into each other at once

- **GIVEN** two people sharing on a robot see the folders "Arm" and "Elevator" at the top level
- **WHEN** one moves "Arm" into "Elevator" while the other moves "Elevator" into "Arm"
- **THEN** both see the same result, with one folder inside the other and every dashboard still listed

#### Scenario: Move into a folder being closed

- **GIVEN** a member is offline with a Cloud dashboard at the top level
- **WHEN** they move it into the "Old" folder while another member closes "Old", then they reconnect
- **THEN** both see the dashboard where "Old" was, and "Old" stays closed

### Requirement: Cloud and robot-only folders

The Shared section SHALL list Cloud dashboards and folders first, then robot-only ones. A folder MUST hold only Cloud or only robot-only dashboards and folders. Dropping a robot-only dashboard or folder among the Cloud ones or into a Cloud folder MUST move it to Cloud, keeping its folders and order (see Move a robot-only dashboard to Cloud). Guests, and members not connected to Cloud, MUST NOT be offered those drops. Cloud dashboards and folders MUST NOT be dropped among robot-only ones.

#### Scenario: Drag a robot-only folder into a Cloud folder

- **GIVEN** a member connected to Cloud sees a robot-only "Pit" folder and a Cloud "Week 1" folder in Shared
- **WHEN** they drag "Pit" into "Week 1"
- **THEN** "Pit" and its dashboards are in "Week 1" for every member
- **AND** they're no longer robot-only dashboards on the robot

#### Scenario: A guest drags a robot-only dashboard

- **GIVEN** a guest on a linked robot sees Cloud folders and robot-only dashboards in Shared
- **WHEN** they drag a robot-only dashboard over a Cloud folder
- **THEN** no drop placeholder is shown there

### Requirement: Share a dashboard

Users SHALL be able to share a dashboard by dragging it into the Shared section, by dropping a pane there, or with Move to in its menu. For a signed-in member, these actions SHALL share the dashboard to their team without asking them to choose a destination. A signed-out user SHALL be able to share on the connected robot without a Cloud account. A newly shared dashboard MUST appear in the Shared section of the people it is shared with without any action on their part.

#### Scenario: Share to a team

- **GIVEN** a member is signed in, can open the team's Cloud dashboards, and is connected to Cloud with no robot connected
- **WHEN** they drag a dashboard into the Shared section
- **THEN** it appears in Shared for the other connected members
- **AND** another member can open it later even if the person who shared it has gone offline

#### Scenario: Share without an account

- **GIVEN** two signed-out users are connected to the same real robot for sharing
- **WHEN** one chooses Move to, then Shared, in a dashboard's menu
- **THEN** the dashboard shows up in the Shared section of the other

#### Scenario: Drop a pane

- **GIVEN** sharing is available
- **WHEN** a user drops a pane on the Shared section
- **THEN** the pane moves to a new shared dashboard

### Requirement: Share a folder

Dragging a folder into the Shared section SHALL share it with everything in it, keeping its folders and order. Dropping a dashboard into a shared folder, or making a new dashboard in one, MUST share it there. Closing a shared folder SHALL close it and everything in it for everyone, together, the same way as closing a shared dashboard.

#### Scenario: Close a shared folder

- **GIVEN** a Cloud folder holds two dashboards
- **WHEN** a member closes the folder, then reopens it
- **THEN** the folder and both dashboards disappear for the rest of the team, then come back

#### Scenario: Share a folder

- **GIVEN** a member is connected to Cloud and has a "Practice" folder holding two dashboards and a "Drive" folder
- **WHEN** they drag "Practice" into the Shared section
- **THEN** other members see "Practice" in Shared, with the same dashboards and "Drive" folder in the same order

### Requirement: Edit together

Edits SHALL sync in real time over active sharing paths and within one second between peers on the same robot. Concurrent changes MUST merge without discarding independent edits. Besides the Shared section's order and folders (see Synced order and folders), only the dashboard's name, lock, pane layout, widget settings, and bindings SHALL sync. Logs, live values, the data source, timeline cursor, focused pane, and zoomed pane MUST stay local. Undo MUST undo only the user's own edits.

#### Scenario: Edit the same widget at once

- **GIVEN** two people have the same shared dashboard open
- **WHEN** one adds an entry to a graph while the other changes the color of another entry on it
- **THEN** both see the graph with the added entry and the changed color

#### Scenario: Split the same pane at once

- **WHEN** two people split the same pane at the same moment
- **THEN** both see the same layout, with every pane kept

#### Scenario: Different sources

- **GIVEN** two people have the same shared dashboard open, one connected live and one replaying a log
- **WHEN** one of them edits the layout and scrubs the timeline
- **THEN** the other sees the layout change but keeps their own data source and timeline position

### Requirement: Lock shared dashboards

Whether a dashboard is locked SHALL sync like its name, so locking a shared dashboard locks it for everyone it's shared with, and any member or robot guest MUST be able to unlock it (see the dashboards spec). A lock only guards against accidental edits and MUST NOT be treated as a permission: Studio MUST keep edits from other peers that it receives while a dashboard is locked, such as edits made offline before it was locked.

#### Scenario: Lock a team dashboard

- **GIVEN** two members have the same Cloud dashboard open
- **WHEN** one locks it
- **THEN** the other can't edit it until someone unlocks it

#### Scenario: Offline edits to a dashboard locked meanwhile

- **GIVEN** a member splits a pane in a Cloud dashboard while offline
- **WHEN** another member locks the dashboard, then the first member reconnects
- **THEN** both see the split, and the dashboard stays locked

### Requirement: Team dashboard sync

A syncing device SHALL use one connection for the team's dashboard edits, folders and ordering. Each dashboard MUST resume independently from the last update saved on the device. Upgrading MUST preserve existing dashboards, pending edits and encrypted data without requiring another team member to be online.

#### Scenario: Reconnect with a season archive

- **GIVEN** a member has synced the team's dashboards and folders
- **WHEN** the member reopens Studio after one dashboard changed
- **THEN** Studio receives the missed edits without downloading the unchanged dashboards again
- **AND** the member can edit the open dashboard while other dashboards catch up

### Requirement: Offline Cloud editing

A signed-in member who can open the team's dashboards on the device SHALL be able to open and edit previously synced Cloud dashboards while offline. On reconnect, pending edits MUST merge with missed edits if the account still has the membership under which it made the edits. Publishing a new Cloud dashboard, changing membership or invites, and changing robot links MUST require a live Cloud connection and MUST NOT be queued while offline.

#### Scenario: Merge changes after reconnecting

- **GIVEN** a member opens a previously synced Cloud dashboard while offline
- **WHEN** they split one pane while an online member edits a widget in another pane
- **AND** the offline member reconnects with access to the dashboard
- **THEN** both members see the split and the widget edit

### Requirement: Outdated Studio

Cloud SHALL tell Studio which versions it still syncs with. A version it no longer syncs with MUST NOT sync, and MUST offer to update Studio. Until it's updated, it MUST work like offline Cloud editing, and changes that need a live Cloud connection MUST say to update Studio.

#### Scenario: Open an old version

- **GIVEN** Cloud changed since the version of Studio on a member's phone
- **WHEN** they open Studio on the phone
- **THEN** Studio says to update it and doesn't sync the team's dashboards
- **AND** closing a Cloud dashboard says to update Studio, and the dashboard stays open for the team

### Requirement: Signing out

Signing out SHALL immediately hide the dashboards available through that account, including offline. Studio MUST keep pending Cloud edits separate from other accounts. Studio MUST only resume upload of those edits when the same account signs in again and still has the membership under which it made them. Signing out MUST NOT affect local dashboards or access as a robot guest.

#### Scenario: Switch accounts with pending edits

- **GIVEN** a member has pending edits to a Cloud dashboard
- **WHEN** they sign out and sign in with another account
- **THEN** the other account does not inherit the previous account's Cloud access or upload its edits

### Requirement: Stop sharing

Dragging a shared dashboard out of the Shared section, or moving it out with Move to in its menu, SHALL stop sharing it for everyone: it's closed for others, and the user who stopped sharing it keeps a copy on their device. Stopping sharing a Cloud dashboard closes it for the whole team, so it MUST require a live Cloud connection, like closing it. Stopping sharing a folder the same ways SHALL stop sharing everything in it, and the copies MUST keep its folders and order.

#### Scenario: Drag a dashboard out

- **GIVEN** a robot-only dashboard is shared with two other laptops
- **WHEN** a user drags it out of the Shared section
- **THEN** it's listed with their other dashboards
- **AND** it disappears from the other laptops

#### Scenario: Stop sharing a Cloud dashboard with the menu

- **GIVEN** a member is connected to Cloud and their team shares a Cloud dashboard
- **WHEN** they choose Move to, then Dashboards, in its menu
- **THEN** it's listed with their other dashboards
- **AND** it disappears from Shared for the rest of the team

#### Scenario: Stop sharing the open dashboard

- **GIVEN** a member has a shared dashboard open
- **WHEN** they stop sharing it, or the folder it's in
- **THEN** their private copy of it stays open

#### Scenario: Stop sharing another dashboard

- **GIVEN** a member has one dashboard open
- **WHEN** they stop sharing a different one from its menu in the sidebar
- **THEN** the open dashboard doesn't change

#### Scenario: Stop sharing a Cloud dashboard while offline

- **GIVEN** a member isn't connected to Cloud
- **WHEN** they drag a Cloud dashboard out of the Shared section
- **THEN** it stays shared, and Studio says to connect to Cloud first

#### Scenario: Drag a folder out

- **GIVEN** a robot-only "Pit" folder holding two dashboards is shared with another laptop
- **WHEN** a user drags "Pit" into the Dashboards section
- **THEN** a "Pit" folder holding copies of both dashboards is listed with their other dashboards
- **AND** "Pit" disappears from the other laptop

### Requirement: Close a shared dashboard

Closing a shared dashboard SHALL remove it from Shared for everyone, including when a guest closes it from a linked robot. Closing MUST require an active sharing connection for that dashboard, either through Cloud or a robot, and MUST NOT be queued when neither path is connected. Reopening it with Reopen closed dashboard MUST bring it back for everyone. For a robot-only dashboard, devices that missed the close MUST learn of it on reconnect for at least 30 days, instead of sharing it again.

#### Scenario: Close and reopen

- **GIVEN** a dashboard is shared with another laptop
- **WHEN** a user closes it and confirms, then reopens it
- **THEN** it disappears from the other laptop, then comes back

#### Scenario: A guest closes a Cloud dashboard

- **GIVEN** a guest has a Cloud dashboard open through a linked robot
- **WHEN** the guest closes it on the robot sharing connection
- **THEN** it disappears for the robot's peers
- **AND** it disappears for Cloud members once an authorized Studio relays the close

#### Scenario: Close while disconnected

- **GIVEN** a user has a cached shared dashboard open with neither sharing path connected for it
- **WHEN** they try to close the dashboard
- **THEN** Studio does not ask for confirmation, close it, or queue a close for later

#### Scenario: Closed while away

- **GIVEN** a laptop with a robot-only dashboard is turned off
- **WHEN** someone closes the dashboard, and the laptop reconnects to the robot the next day
- **THEN** the dashboard disappears from that laptop instead of coming back for everyone

### Requirement: Confirm closing shared dashboards

Studio MUST ask for confirmation before the user closes shared dashboards, including when they're closed along with dashboards on the device, since they close for everyone. Closing only dashboards on the device MUST NOT ask.

#### Scenario: Cancel closing

- **GIVEN** a user selected a shared dashboard and a dashboard on their device
- **WHEN** they choose Close 2 dashboards, then cancel the confirmation
- **THEN** both dashboards stay open

### Requirement: Shared on a robot

Robot-only dashboards SHALL belong to the robot set in Settings. Robot-only dashboards shared on another robot MUST NOT be shown or sent while connected to a different robot. Simulators MAY be data sources but MUST NOT be used for dashboard sharing, including as a fallback for robot-only sharing.

#### Scenario: Only the simulator is reachable

- **GIVEN** the configured robot is unavailable and a simulator is running
- **WHEN** the user connects to the simulator as a data source
- **THEN** Studio can show the simulator's live data without syncing dashboards through it

#### Scenario: Help another team

- **GIVEN** a user has robot-only dashboards shared on team 581's robot
- **WHEN** they change the robot connection to team 254
- **THEN** team 581's shared dashboards are hidden, and aren't sent to team 254's robot

### Requirement: Persistent robot identity

Studio SHALL initialize a random UUID on the robot's sharing connection using a persistent NetworkTables topic. Both kinds of sharing MUST use this identity across addresses. The robot network is trusted. Copying its persistence file can duplicate its identity. The ID grants no direct Cloud access. Only identity and link metadata SHALL be persistent on the server. Any peer can retain dashboard copies through restarts without Cloud credentials or a special hosting role.

#### Scenario: A peer stays on the robot

- **WHEN** the peer restarts with saved copies
- **THEN** it can resume sharing on the same robot and link without a Cloud account

### Requirement: Identify before sharing

Studio MAY remember the last robot at each address for offline use. Studio MUST verify identity on each connection before exchanging dashboards. If identification fails, warn the user and leave live data available. Losing the persistent ID creates a new robot requiring a new link. Studio MUST isolate this protocol from address-based sharing, keep existing Cloud clients working and move older address-based dashboards and folders to the device without publishing them.

#### Scenario: Switch between radio and USB

- **GIVEN** a robot has a linked team and robot-only dashboards
- **WHEN** a member reconnects to the same robot over USB
- **THEN** both collections follow the robot
- **AND** another robot at that address receives neither collection

#### Scenario: Upgrade with an address-based folder

- **WHEN** a device upgrades with robot-only dashboards in a folder
- **THEN** the folder and its dashboards are device-only until explicitly shared again

### Requirement: Link robots to a team

Any member SHALL be able to manage multiple robots independently in Linked robots on the Cloud page. Show each robot's editable name, identifier and local connection status. Suggest a name from the connection target. Linking MUST require a live connection to both Cloud and the identified robot and confirmation that anyone on that network can read, edit and close every team dashboard, even with encryption on. Renaming and unlinking MUST work remotely with a live Cloud connection.

#### Scenario: Link from the Cloud page

- **WHEN** a member confirms linking the connected robot
- **THEN** every team member sees its name and identifier

### Requirement: Transfer a robot

A robot MUST belong to at most one team. Transferring it MUST explicitly confirm replacing the current link without revealing the previous team's name. A concurrent change to the link MUST invalidate that confirmation.

#### Scenario: A different member transfers the robot first

- **WHEN** a member confirms replacing a link that already ended
- **THEN** the current link stays unchanged

### Requirement: Expose dashboards only on linked robots

Connecting to a robot MUST NOT link it by itself. Team numbers and IP addresses are connection targets, not Cloud identities or credentials. When Studio bridges a linked robot, it MUST make all the team's Cloud dashboards available on that robot, with no per-dashboard robot selection. Studio MUST NOT send Cloud dashboards to an unlinked robot.

#### Scenario: Share across team numbers

- **GIVEN** a member links the varsity robot and a robot with a different offseason team number
- **WHEN** a member's Studio bridges either linked robot to Cloud
- **THEN** peers on that robot can see every dashboard shared in the team's Cloud

#### Scenario: Connect to an unrelated robot

- **GIVEN** a signed-in member has Cloud dashboards in Shared
- **WHEN** they connect to a robot their team hasn't linked
- **THEN** their Cloud dashboards stay available to the member but are not shared to that robot

### Requirement: Move a robot-only dashboard to Cloud

Linking a robot MUST NOT upload any of its existing robot-only dashboards. A team member SHALL be able to explicitly move a robot-only dashboard or folder into the team's Cloud while connected to Cloud, without leaving a second independently editable copy on the robot.

#### Scenario: Link a robot that already has dashboards

- **GIVEN** a robot already has a robot-only dashboard
- **WHEN** a member links the robot to the team
- **THEN** the dashboard stays robot-only until a member explicitly moves it to Cloud

### Requirement: Sync Cloud with a linked robot

Cloud SHALL keep a durable copy of each Cloud dashboard. A signed-in member's Studio with access to the team's dashboards SHALL sync the same dashboards both ways while connected to Cloud and a linked robot, without new robot software or an always-on bridge. Studio MUST check the robot's link before resuming the bridge on reconnect and stop bridging when it learns the robot was unlinked. Unlinking MUST NOT recall copies or undo changes already synced.

#### Scenario: Reconnect with a valid link

- **WHEN** both connections return
- **THEN** Studio checks the link with Cloud before sending new team content

### Requirement: Link lifetime

Every eligible Studio MAY bridge concurrently. Independent bridges MUST converge without duplicating edits. Every new link MUST have a fresh identity. A peer learning of unlink or transfer MUST hide the old guest collection, stop publishing it and never relay its pending changes through another link. Peers without that information can continue exchanging exposed copies. A connected member MUST communicate the current link state to the robot.

#### Scenario: Relink after an offline edit

- **GIVEN** a guest edited a dashboard after the last bridge disconnected
- **WHEN** someone unlinks and relinks the same robot before that guest returns
- **THEN** the guest's pending edits do not enter Cloud through the new link

#### Scenario: A robot is unlinked while a bridge is disconnected

- **GIVEN** Studio was bridging a linked robot before going offline
- **WHEN** a member unlinks that robot and Studio reconnects
- **THEN** Studio does not resume bridging the robot
- **AND** changes already synced to Cloud remain there

#### Scenario: A guest organizes bridged dashboards

- **GIVEN** a member's Studio is bridging a linked robot
- **WHEN** a guest on the robot moves a Cloud dashboard into a Cloud folder
- **THEN** members see it in that folder too, and guests see the team's order and folders

### Requirement: Robot guests

Anyone connected to a linked robot for sharing SHALL be able to receive, edit, organize, and close dashboards exposed there without signing in. This MUST NOT grant membership, direct Cloud access, team browsing, or admin rights. Guest changes SHALL reach Cloud when a Studio authorized to bridge that robot receives and relays them. If no bridge is active when the guest edits, a device carrying the change must sync with an authorized Studio later for it to reach Cloud.

#### Scenario: A guest closes a dashboard without Cloud access

- **WHEN** an authorized bridge receives the close
- **THEN** it closes the team dashboard without granting the guest Cloud access

### Requirement: Guest copies

Guests SHALL retain and edit exposed dashboards offline, create folders, reopen dashboards and duplicate them locally. They MUST NOT publish new Cloud dashboards or move bridged ones out of Shared. Newly shared guest dashboards stay robot-only. A member without Cloud connectivity SHALL participate through the exposed copies while connected to the robot. Private Cloud edits MUST stay separate until the link is verified.

#### Scenario: A member has unverified changes

- **WHEN** a member connects to the robot without internet
- **THEN** they can edit previously exposed copies without publishing private Cloud changes

### Requirement: Visiting another team

Members visiting another team's robot remain guests there. When multiple collections are present, Studio MUST distinguish the member's Cloud dashboards, guest dashboards and robot-only dashboards in that order, showing each dashboard once.

#### Scenario: Visit another team's linked robot

- **WHEN** a member connects to a robot linked to another team
- **THEN** they can organize that robot's guest dashboards without sharing their own team's dashboards or uploading guest dashboards to their team

#### Scenario: A member bridges a dashboard

- **GIVEN** a member's Studio is bridging a Cloud dashboard to an explicitly linked robot
- **WHEN** Studio receives dashboard content from Cloud
- **THEN** it shares a readable copy, including dashboard, folder, and entry names, over the robot connection
- **AND** the robot and guests never receive the team secret

#### Scenario: Guest edits without a bridge

- **GIVEN** a guest has a team's dashboard through a linked robot and no Studio is bridging it
- **WHEN** the guest adds a graph using the robot sharing connection
- **THEN** Cloud members do not see the graph yet
- **AND** the graph appears for them when a device carrying the edit syncs with a Studio that relays it to Cloud

### Requirement: Sync connection

Studio SHALL connect to the configured robot for sharing whenever the app is open, separately from the active data source. It MUST NOT ask for local network access for sharing unless the user has shared dashboards. Changing the robot connection setting MUST NOT reconnect unless it points to a different robot, so editing it doesn't interrupt syncing.

#### Scenario: Reviewing a log in the pits

- **GIVEN** a user is replaying a log while the robot is on
- **THEN** shared dashboards stay in sync with others connected to the robot

#### Scenario: Editing the robot connection

- **GIVEN** shared dashboards are synced with a robot
- **WHEN** a user types an IP address into the robot connection setting
- **THEN** sharing stays connected until the address is complete

### Requirement: Presence

Studio SHALL show who else has a shared dashboard open, the same way whether it's shared through Cloud or a robot. The sidebar MUST show one avatar per other user, not per window or pane, and each pane header MUST show an avatar for each other window whose last focused pane it is. Only each user's last focused or used window SHALL look active. Studio MUST NOT show the user's own windows, offline users, or last-seen times.

#### Scenario: A teammate has two Cloud windows open

- **GIVEN** a teammate is viewing the same Cloud dashboard in two windows
- **WHEN** one window closes
- **THEN** other viewers still see exactly one sidebar avatar for the teammate

#### Scenario: Several windows

- **GIVEN** a user has a shared dashboard open in two windows, each focused on a different pane
- **WHEN** they click in one window
- **THEN** others see that window's pane avatar as active and the other window's grayed out

### Requirement: Sidebar avatars fit beside the dashboard's name

When a row doesn't have room for its avatars and enough of the dashboard's name to identify it, avatars SHALL collapse into a count of the remaining users, down to just the count. Hovering an avatar MUST show the user's name, and hovering the count MUST show the names of the users it stands for.

#### Scenario: Not enough room for every avatar

- **GIVEN** several teammates are viewing a shared dashboard with a long name, nested in folders
- **WHEN** the row can't fit every avatar beside the name
- **THEN** some avatars collapse into a count, and the start of the name stays readable
- **AND** hovering the count shows who it stands for

### Requirement: Sidebar avatars make room for the row's controls

Sidebar avatars SHALL sit at the end of the row, beside the lock if it's showing, and slide over when the row's controls appear. They MUST stay visible while the row is hovered, and hovering it MUST NOT change how many are shown.

#### Scenario: Hover a locked dashboard with viewers

- **GIVEN** teammates are viewing the open dashboard, which is locked
- **WHEN** the user hovers its row
- **THEN** the avatars and the lock slide over together to make room for the menu button

### Requirement: Presence connections

Each window SHALL share its presence on every connection it has to the dashboard, Cloud or the robot, and the bridge MUST NOT relay it. A signed-in member MUST count as one user on every device and connection, and a window seen through both connections MUST show once. Cloud MUST check current team membership on presence reads and writes. With end-to-end encryption on, Studio MUST encrypt Cloud presence like dashboard edits.

#### Scenario: A member on both connections

- **GIVEN** two members are viewing a Cloud dashboard bridged to a linked robot, each connected to Cloud and the robot
- **WHEN** one of them focuses another pane
- **THEN** the other sees one avatar for them, on that pane

#### Scenario: A robot guest edits a bridged dashboard

- **GIVEN** Studio is bridging a shared dashboard between Cloud and a linked robot
- **WHEN** a robot guest edits a pane
- **THEN** other robot viewers see the guest's presence on that pane
- **AND** members only on Cloud receive the edit without seeing the guest's avatar

#### Scenario: A member is removed

- **GIVEN** a member is viewing a Cloud dashboard
- **WHEN** an admin removes them from the team
- **THEN** their avatar disappears for the team right away

### Requirement: Presence lifetime

Avatars MUST disappear when a window closes, leaves the dashboard, or disconnects. A Cloud window that stops without leaving MUST disappear within about a minute. Presence MUST NOT be saved or replayed, and Cloud MUST NOT keep a history of it.

#### Scenario: Close a window

- **WHEN** a user closes a window showing a shared dashboard
- **THEN** its avatars disappear for others

#### Scenario: A laptop goes to sleep

- **GIVEN** a member is viewing a Cloud dashboard
- **WHEN** their laptop goes to sleep without closing Studio
- **THEN** their avatar disappears for the team within about a minute

### Requirement: Identity

Others SHALL see signed-in users by their Cloud display name, including when sharing on a robot. Signed-out users SHALL use the name set in Settings. Users without a name MUST be shown as "Anonymous" followed by a dog breed that stays the same on their device. Signed-out users without a name MUST be prompted to set one the first time they open a shared dashboard.

#### Scenario: Cloud name changes while sharing on a robot

- **GIVEN** a signed-in user is viewing a dashboard shared through a robot
- **WHEN** they change their Cloud display name
- **THEN** other robot viewers see the updated name without reopening the dashboard

#### Scenario: No name set

- **GIVEN** the user is signed out and hasn't set a name
- **WHEN** they open a shared dashboard for the first time
- **THEN** they're shown as, ex., "Anonymous Corgi"
- **AND** a toast offers to set their name
