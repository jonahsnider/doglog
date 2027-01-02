# dashboards Specification

## Purpose

Define how users create, arrange, organize, and close dashboards, which are source-agnostic layouts of widget panes that persist locally on the device. Shared dashboards also sync their order and folders (see the shared-dashboards spec).

## Requirements

### Requirement: Source-agnostic dashboards

Dashboards SHALL reference data only by entry name, so the same dashboard works with any data source.

#### Scenario: Same dashboard live and replayed

- **GIVEN** a dashboard built while connected to a robot
- **WHEN** the user opens a log from that robot
- **THEN** the dashboard's widgets show the matching entries from the log, including topics the log recorded from NetworkTables under `/NT:` (see the data-sources spec)

### Requirement: Create a dashboard

Users SHALL be able to create a new, empty dashboard from the sidebar. New dashboards MUST be added to the top of the dashboard list.

#### Scenario: New dashboard

- **WHEN** the user presses New dashboard
- **THEN** an empty dashboard is added to the top of the list
- **AND** it is opened

### Requirement: Suggested names

A dashboard the user hasn't named SHALL be named after the topics of its entries, updating as they change. A widget without entries, or with only its widget type's default entries, MUST contribute its pane header's name as a topic instead, ex. "Console" or "Controller 1". Topics that only differ in case MUST be combined. Topics MUST be listed with the ones from the most entries first, then in layout order, and past three topics, the rest MUST be counted.

#### Scenario: Name from entries

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it shows `/Robot/Localization/Pose` and `/Robot/Intake/Speed`
- **THEN** it's named "Localization & Intake"

#### Scenario: Many topics

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it shows entries from Swerve, Drive, Shooter, and Vision
- **THEN** it's named "Swerve, Drive, & 2 more"

#### Scenario: Most shown topic first

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it shows `/DS:enabled` and then three `/Robot/Shooter` entries
- **THEN** it's named "Shooter & Driver Station"

#### Scenario: Empty dashboard name

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it has no widgets
- **THEN** it's named "Empty dashboard"

#### Scenario: Default console

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it only has a console showing `/console` and `/messages`
- **THEN** it's named "Console"

#### Scenario: Named dashboards keep their name

- **GIVEN** a dashboard the user renamed to "Arm tuning"
- **WHEN** a widget is added to it
- **THEN** it's still named "Arm tuning"

### Requirement: Field and robot topics in suggested names

In [suggested names](#requirement-suggested-names), a robot widget SHALL contribute its picked robot's name as written instead of its entries' topics, or "Robot" for the swerve drivebase. A field widget SHALL leave out its robot's pose, and the parts and mechanisms drawn on robots, contributing "Field" when nothing else is left. Roles the user hasn't picked MUST be guessed from entry names, so names are the same without a source.

#### Scenario: Field with only a robot

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it only has a field showing `/Robot/Drive/Pose` and `/Robot/ComponentPoses`
- **THEN** it's named "Field"

#### Scenario: Field with a path

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it only has a field showing `/Robot/Localization/Pose` and `/Robot/Autos/PlannedPath`
- **THEN** it's named "Autos"

#### Scenario: Robot widget

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it only has a robot widget with the robot "Comp Bot" showing `/Robot/ComponentPoses`
- **THEN** it's named "Comp Bot"

#### Scenario: Robot pose without a picked role

- **GIVEN** a field where no entry has the robot role picked
- **THEN** the first entry without a picked role whose name ends in "Pose", "Pose2d", or "Pose3d", ignoring case, counts as the robot's pose, unless it's a ghost

#### Scenario: Parts without a picked role

- **GIVEN** a field entry without a picked role
- **WHEN** the last part of its name contains "component", ignoring case
- **THEN** it counts as the robot's parts

#### Scenario: Mechanism without a picked role

- **GIVEN** a field entry without a picked role
- **WHEN** its name ends in "Mechanism", "Mechanism2d", "Mech", or "Mech2d", ignoring case
- **THEN** it counts as a mechanism drawn on the robot

### Requirement: Entry topics

An entry's topic SHALL be the first segment of its name that isn't `Telemetry`, `Robot`, `RealOutputs`, `AdvantageKit`, `NT:`, `SmartDashboard`, `Shuffleboard`, or `Tunable`, in sentence case. Segments MUST be split into words at spaces, underscores, hyphens, and camel case, and words in all caps MUST be kept as acronyms. Common FRC product and library names MUST keep their own spelling. WPILib's Driver Station entries, ex. `/DS:enabled`, MUST have the topic "Driver Station".

#### Scenario: Live and recorded telemetry

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it shows `/Telemetry/Arm/Angle` and `/NT:/Telemetry/Drive/Speed`
- **THEN** it's named "Arm & Drive"

#### Scenario: Tunables and NetworkTables entries

- **GIVEN** a dashboard the user hasn't named
- **WHEN** it shows `/Robot/Tunable/Shooter/kP` and `/NT:/limelight-right/tx`
- **THEN** it's named "Shooter & Limelight right"

#### Scenario: Words and acronyms

- **WHEN** a dashboard shows `/Robot/HopperManager/State`, `/Robot/shooter_hood/Angle`, or `/NT:/FMSInfo/IsRedAlliance`
- **THEN** their topics are "Hopper manager", "Shooter hood", and "FMS info"

#### Scenario: Known names

- **WHEN** a dashboard shows `/Robot/CANcoder/Position` or `/Robot/TopLeds/Color`
- **THEN** their topics are "CANcoder" and "Top LEDs"

### Requirement: Dashboard icons

A dashboard's icon in the sidebar SHALL be the icon of the widget in its biggest pane, the first one in layout order on ties. Empty panes MUST be ignored. A dashboard without widgets MUST show a generic dashboard icon.

#### Scenario: Icon follows contents

- **GIVEN** a dashboard with a console taking up most of it and two smaller tables
- **THEN** its sidebar icon is the console's icon

### Requirement: Rename a dashboard

Users SHALL be able to rename a dashboard inline in the sidebar. The name field MUST start with the dashboard's current name selected, and MUST show the suggested name as a placeholder when cleared. A blank name MUST go back to the suggested name, and keeping a suggested name unchanged MUST leave it following the dashboard's contents.

#### Scenario: Current name is prefilled

- **WHEN** the user starts renaming a dashboard
- **THEN** the name field contains its current name, all selected
- **AND** the dashboard's icon and name stay where they were

#### Scenario: Inline rename

- **WHEN** the user renames a dashboard to "Arm tuning"
- **THEN** the sidebar shows "Arm tuning"

#### Scenario: Clear a name

- **GIVEN** a dashboard the user renamed
- **WHEN** the user renames it to a blank name
- **THEN** it's named after its contents again

#### Scenario: Double-click to rename

- **WHEN** the user double-clicks a dashboard in the sidebar
- **THEN** its name becomes editable in place

### Requirement: Keep a recent 3D dashboard ready

When switching between dashboards, the app SHALL keep at most one inactive dashboard with a 3D Field or Robot loaded. The inactive layout MUST NOT draw or respond to dashboard input.

#### Scenario: Return to a recent 3D dashboard

- **GIVEN** a dashboard with a 3D Field or Robot has drawn
- **WHEN** the user switches to another dashboard and back
- **THEN** the 3D view reuses its existing scene instead of opening a new one

### Requirement: Show a large dashboard's panes first

When a dashboard with more than four widgets opens without having been prepared in the background, the app SHALL show its panes with their headers and controls first, then fill in its widgets after that frame, fading them in. Dashboards with four or fewer widgets, and dashboards prepared while their sidebar link was hovered or focused, MUST show their widgets in the same frame as their panes. Pane sizes and headers MUST NOT move when the widgets appear.

#### Scenario: Open a large dashboard

- **GIVEN** a dashboard with twelve widgets that isn't prepared in the background
- **WHEN** the user opens it
- **THEN** its panes and headers appear first, with empty bodies
- **AND** its widgets fade in on a following frame without moving the panes

#### Scenario: Open a small dashboard

- **GIVEN** a dashboard with one graph
- **WHEN** the user opens it
- **THEN** the graph appears in the same frame as its pane

### Requirement: Preview a dashboard

Hovering a dashboard in the sidebar SHALL show a miniature of its pane layout, with each pane showing its widget's icon. The preview MUST stay open when the pointer moves onto it, and clicking it MUST open that dashboard and dismiss the preview. The selected dashboard MUST NOT show a preview, since it's already on screen. A dashboard whose layout is a single empty pane MUST NOT show a preview.

#### Scenario: Hover another dashboard

- **WHEN** the user hovers a dashboard that isn't selected
- **THEN** a miniature of its pane layout is shown next to it

#### Scenario: Open a dashboard from its preview

- **GIVEN** a dashboard's hover preview is visible
- **WHEN** the user moves the pointer onto the preview and clicks it
- **THEN** that dashboard opens and its preview disappears

#### Scenario: Close a dashboard while its preview is visible

- **GIVEN** a dashboard's hover preview is visible
- **WHEN** the user closes that dashboard
- **THEN** its preview disappears as soon as the sidebar row starts to collapse

#### Scenario: Hover the selected dashboard

- **WHEN** the user hovers the selected dashboard
- **THEN** no preview is shown

#### Scenario: Hover an empty dashboard

- **GIVEN** a dashboard whose only pane is empty
- **WHEN** the user hovers it
- **THEN** no preview is shown

### Requirement: Reorder dashboards

Users SHALL be able to reorder dashboards and folders in the sidebar by dragging them, into and out of folders. Dropping on a folder's row MUST move into the top of that folder, and holding a drag over a collapsed folder MUST expand it. A folder MUST NOT be dropped into itself or a folder inside it. Dragging a selected dashboard MUST move the whole selection, keeping its order. Dashboards and folders MUST NOT show tooltips or previews while anything is being dragged.

#### Scenario: Drag to reorder

- **WHEN** the user drags a dashboard above another
- **THEN** the list order updates and is persisted

#### Scenario: Drag into a collapsed folder

- **GIVEN** a collapsed "Tuning" folder holding two dashboards
- **WHEN** the user drags a dashboard over the folder and holds it there
- **THEN** the folder expands
- **AND** dropping the dashboard between its two dashboards puts it there

#### Scenario: Drag a folder into itself

- **GIVEN** a "Season" folder holding a "Week 1" folder
- **WHEN** the user drags "Season" over "Week 1"
- **THEN** no drop placeholder is shown there, and dropping does nothing

### Requirement: Dashboard folders

Users SHALL be able to organize dashboards into folders in either sidebar section. Folders MUST be able to hold dashboards and other folders, with no limit on how deeply they're nested. Each folder row MUST show a caret, pointing right while it's collapsed and down while it's expanded, then the folder's name, with its contents indented below it. A folder MUST belong to one section. The sidebar order is the order of the rows with every folder expanded, so a folder's contents come right after it.

#### Scenario: Collapse the sidebar with folders

- **WHEN** the sidebar collapses to the rail
- **THEN** folder rows disappear without leaving gaps
- **AND** expanded folders show their dashboard icons in order, without indentation
- **AND** collapsed folders hide all their contents
- **AND** peeking or expanding the sidebar restores the folder rows with their expansion state unchanged

#### Scenario: Make a folder

- **WHEN** the user chooses New folder in the Dashboards section menu
- **THEN** an empty folder is added to the top of the section, with its name being edited

#### Scenario: Nested folders

- **GIVEN** a "2027 season" folder
- **WHEN** the user drags a "Week 1" folder holding three dashboards onto it
- **THEN** "Week 1" and its dashboards are shown inside "2027 season", each level indented further

### Requirement: Folder boxes

Like a browser's tab groups, an expanded top-level folder SHALL be shown as a box around its row and its contents. An expanded nested folder SHALL show its own box inside it only while the pointer is over the folder or what's in it, or while something is dragged into it. Collapsed folders and the rail MUST NOT show boxes. Folder rows MUST NOT fill when hovered or pressed.

#### Scenario: Hover a nested folder

- **GIVEN** an expanded "2025" folder holding an expanded "Champs" folder
- **WHEN** the user hovers a dashboard in "Champs"
- **THEN** "Champs" shows a box inside the box of "2025"

### Requirement: Folder colors

A folder menu SHALL offer a row of colors starting with none, then the chart series colors. A folder's color MUST sync like its name and MUST be shown in each viewer's chart palette. The icon-only rail MUST use the standard selection color. In the expanded or peeking sidebar, a colored folder's caret and box MUST take its color, and the open dashboard in it, or the collapsed folder holding it, MUST use that color for selection. Picking a color MUST keep the menu open.

#### Scenario: Color a folder

- **WHEN** the user picks the second color in a folder's menu
- **THEN** its caret and box show the second chart series color, for everyone it's shared with

### Requirement: Emptied folders go away

Like a browser's tab groups, a folder MUST be removed once moving dashboards or folders out of it leaves it showing nothing, and MUST close with them once closing them does, so reopening brings it back. Folders around it MUST follow the same rule. A folder made empty MUST stay until something leaves it. The removal MUST sync as part of the same change.

#### Scenario: Move the last dashboard out

- **GIVEN** a "Practice" folder holding only a "Drive" folder, which holds one dashboard
- **WHEN** the user drags the dashboard out of both folders
- **THEN** "Drive" and "Practice" are removed

#### Scenario: Close the last dashboard

- **GIVEN** a folder holding one dashboard
- **WHEN** the user closes the dashboard, then chooses Reopen closed dashboard
- **THEN** the folder closes with it, and both come back

### Requirement: New folder with dashboards

Like a browser's new tab group, a dashboard's menu SHALL offer **New folder with dashboard**, and the menu of a selection **New folder with dashboards**, next to Move to. Either MUST add a folder where the first of the dashboards was, move them into it in sidebar order, and start renaming it. ⌃⌘N on macOS, or Ctrl+Alt+N on Windows and Linux, MUST do the same for the selected dashboards, or the open dashboard when none are selected.

#### Scenario: Move dashboards to a new folder

- **GIVEN** three dashboards are selected
- **WHEN** the user chooses New folder with dashboards in a selected dashboard's menu
- **THEN** a folder is added where the first of them was, holding the three dashboards in their sidebar order
- **AND** its name is being edited

#### Scenario: New folder with the open dashboard

- **GIVEN** no dashboards are selected
- **WHEN** the user presses ⌃⌘N on macOS
- **THEN** a folder is added where the open dashboard was, holding it

### Requirement: Rename a folder

A new folder SHALL be named "New folder". Users SHALL be able to rename folders inline with Rename in its menu, starting with the current name selected. Double-clicking a folder MUST NOT rename it, since each click expands or collapses it. Renaming a folder to a blank name MUST keep its previous name. Folder names in a section need not be unique.

#### Scenario: Rename a folder

- **WHEN** the user chooses Rename in a folder's menu and types "Arm tuning"
- **THEN** the folder is named "Arm tuning"
- **AND** it stays expanded or collapsed as it was

### Requirement: Collapse folders

Clicking a folder SHALL expand or collapse it. Whether a folder is collapsed MUST be saved on the device and MUST NOT sync to other devices. New folders MUST start expanded. Opening a dashboard in a collapsed folder in any way other than clicking it, ex. from a link, the command palette, or by closing the dashboard above it, MUST expand its folders. A collapsed folder holding the open dashboard MUST show as selected.

#### Scenario: Collapse a folder

- **GIVEN** an expanded folder holding two dashboards
- **WHEN** the user clicks the folder
- **THEN** its dashboards are hidden, and its row stays

#### Scenario: Open a dashboard in a collapsed folder

- **GIVEN** a dashboard inside a collapsed folder, inside another collapsed folder
- **WHEN** the user opens it from the command palette
- **THEN** both folders expand and the dashboard is shown as selected

#### Scenario: Collapse the open dashboard's folder

- **GIVEN** the open dashboard is in an expanded folder
- **WHEN** the user collapses the folder
- **THEN** the folder's row shows as selected

### Requirement: Move to a folder

A dashboard's menu, and the menu of a selection, SHALL offer a Move to submenu listing Shared and its folders, then Dashboards and its folders, with a folder's folders in a submenu after the folder itself. Moving to the other section MUST share or stop sharing, like dragging there. A folder's menu SHALL offer it without the folder and the folders inside it, and with New folder, which puts the folder in a new one where it was. The current location MUST be disabled.

#### Scenario: Move a dashboard with the menu

- **GIVEN** a dashboard at the top level and a "Practice" folder holding a "Drive" folder
- **WHEN** the user chooses Move to, then Practice, then Drive, in the dashboard's menu
- **THEN** the dashboard moves to the top of the "Drive" folder

#### Scenario: Share a dashboard with the menu

- **GIVEN** a dashboard with no folders in either section
- **WHEN** the user opens Move to in its menu
- **THEN** it lists Shared and Dashboards, with Dashboards disabled
- **WHEN** the user chooses Shared
- **THEN** the dashboard is shared, at the top of the Shared section

### Requirement: Combine dashboards

Dragging a dashboard from the sidebar over the open dashboard SHALL show Add left split and Add right split zones. Dropping it on a zone MUST put its panes beside the open dashboard's panes on that side, each taking half the width, and close the dragged dashboard. The zones MUST be disabled when the combined dashboard would have panes narrower than a quarter of it. Dragging the open dashboard MUST NOT show the zones.

#### Scenario: Add a right split

- **GIVEN** dashboard A is open
- **WHEN** the user drags dashboard B from the sidebar onto Add right split
- **THEN** A shows its panes on the left and B's panes on the right
- **AND** B is closed

#### Scenario: Split zones beside open sidebars

- **GIVEN** the entry browser is open and the collapsed sidebar is peeking over the panes
- **WHEN** the user drags a different dashboard
- **THEN** both split zones stay within the visible pane area, clear of both sidebars

#### Scenario: Too many side by side panes

- **GIVEN** the open dashboard already has three panes side by side
- **WHEN** the user drags another dashboard over it
- **THEN** the zones are shown disabled, and dropping on them does nothing

### Requirement: Select several dashboards

⌘ or Ctrl-clicking a dashboard in the sidebar SHALL add it to or remove it from a selection that starts with the open dashboard, and Shift-clicking SHALL select every dashboard between it and the last ⌘ or Ctrl-clicked dashboard, or the open dashboard. Selecting MUST NOT open the dashboard. Ranges MUST skip folders and the dashboards in collapsed ones. Clicking a dashboard or the empty space below the dashboards, or pressing Escape, SHALL clear the selection.

#### Scenario: Shift-click a range

- **GIVEN** the first dashboard is open
- **WHEN** the user Shift-clicks the third dashboard
- **THEN** the first three dashboards are selected, and the first is still open

#### Scenario: Shift-click past a collapsed folder

- **GIVEN** the first dashboard is open, and a collapsed folder is between it and the second dashboard
- **WHEN** the user Shift-clicks the second dashboard
- **THEN** the two dashboards are selected, and the dashboards in the collapsed folder aren't

### Requirement: Act on selected dashboards

While two or more dashboards are selected, the menus of selected dashboards SHALL offer Open as split, Duplicate dashboards, Lock dashboards (Unlock dashboards when every one is locked), and Close dashboards for the whole selection. Open as split MUST be disabled when any of them is locked.

#### Scenario: Open as split

- **GIVEN** dashboards A, B, and C are selected, in that order in the sidebar
- **WHEN** the user chooses Open as split
- **THEN** A shows its panes, B's panes, and C's panes side by side, each taking a third of the width
- **AND** B and C are closed together, and A is opened

#### Scenario: Too many side by side panes to split

- **GIVEN** the selected dashboards would have panes narrower than a quarter of the combined dashboard
- **WHEN** the user opens a selected dashboard's menu
- **THEN** Open as split is disabled

#### Scenario: Close the selection

- **GIVEN** three dashboards are selected
- **WHEN** the user chooses Close 3 dashboards
- **THEN** they're closed together, and reopen together

### Requirement: Duplicate dashboards

Users SHALL be able to duplicate a dashboard, or every selected dashboard, from their menus. Each copy MUST go right below its original with the same name and panes, and the first copy MUST be opened. Copies MUST be able to be combined with their originals.

#### Scenario: Duplicate a dashboard

- **WHEN** the user chooses Duplicate on the second dashboard
- **THEN** a copy of it is the third dashboard, and is opened

### Requirement: Lock a dashboard

Users SHALL be able to lock and unlock a dashboard from its menu, the menus of selected dashboards, the command palette, and the pane context menu (Unlock only). Anyone who can edit a dashboard MUST be able to lock or unlock it. New dashboards and duplicates of locked dashboards MUST start unlocked.

#### Scenario: Duplicate a locked dashboard

- **GIVEN** a locked dashboard
- **WHEN** the user chooses Duplicate
- **THEN** the copy is unlocked, and the original stays locked

#### Scenario: Unlock from a toast on a phone

- **GIVEN** a locked dashboard open in the iOS or Android app
- **WHEN** an edit shows the locked toast and the user presses Unlock
- **THEN** the saved dashboard is unlocked, and later edits are saved

### Requirement: Lock a folder's dashboards

A folder's menu SHALL lock every dashboard in it, including in its folders, or unlock them all when any is locked. It MUST be disabled for a folder with no dashboards. Dashboards added to the folder later MUST NOT be locked because of it.

#### Scenario: Archive a past season

- **GIVEN** a "2025" folder whose dashboards and the dashboards in its folders are unlocked
- **WHEN** the user chooses Lock dashboards in its menu
- **THEN** every one of those dashboards is locked

#### Scenario: Unlock a partly locked folder

- **GIVEN** a folder with one locked dashboard and one unlocked dashboard
- **WHEN** the user opens its menu
- **THEN** it offers Unlock dashboards, which unlocks both

### Requirement: Locked dashboards don't change

A locked dashboard MUST NOT change its name, pane layout, divider positions, widget types, widget options, or bindings, including binding colors and source pins. This MUST hold for every way of editing it: menus, drops, commands, shortcuts, undo, and controls inside widgets.

#### Scenario: Lock a dashboard

- **GIVEN** a dashboard with a graph beside a field
- **WHEN** the user chooses Lock dashboard in its menu
- **THEN** its panes can't be split, closed, moved, or resized, and its widgets can't be changed or rebound

### Requirement: What a locked dashboard allows

A locked dashboard SHALL still allow anything that doesn't change it: zooming and focusing panes, switching panes on phones, moving around inside widgets, the timeline and data source, and capturing images and videos. It SHALL also allow hiding and showing entries, editing notes, and changing which video a video widget plays and how it's synced.

#### Scenario: Review a match on a locked dashboard

- **GIVEN** a locked dashboard with a graph and a video widget
- **WHEN** the user hides an entry in the graph's legend, picks the match's video, and syncs it
- **THEN** the entry is hidden and the video plays in sync, and the dashboard stays locked

### Requirement: Organize locked dashboards

Locked dashboards SHALL be reordered, moved to folders, shared, made private, and closed like other dashboards. Their menus MUST leave out Rename. A locked dashboard MUST NOT be combined with other dashboards, whether it's dragged or open, or opened as a split with them, and its panes MUST NOT be moved out of it.

#### Scenario: Combine with a locked dashboard

- **GIVEN** dashboard A is locked and open
- **WHEN** the user drags dashboard B over it
- **THEN** no Add left split or Add right split zones are shown, and neither dashboard changes

### Requirement: Locked dashboards in the sidebar

A locked dashboard's row SHALL show a lock icon at its end, which unlocks the dashboard when clicked. On devices with hover, the icon MUST only show on the open dashboard's row and while the row is hovered or focused, and MUST slide over to make room for the row's menu button, without sliding when reducing motion. On devices without hover, it MUST only show on the open dashboard's row. Unlocked dashboards MUST NOT show an icon, and the collapsed rail MUST NOT show it.

#### Scenario: Hover a locked dashboard

- **GIVEN** a mouse and a locked dashboard that isn't open
- **WHEN** the user hovers its row
- **THEN** its lock icon shows, beside the menu button

#### Scenario: Unlock from the sidebar

- **GIVEN** the open dashboard is locked
- **WHEN** the user clicks the lock icon in its row
- **THEN** the dashboard is unlocked, and the icon goes away

### Requirement: Editing controls on locked dashboards

A locked dashboard's pane headers and pane context menus MUST leave out commands that edit it, such as split, close, Edit entries, and Change widget. Its Widget options SHALL still open, showing each option's value without letting it change, except a video widget's video and sync. It MUST NOT show drop targets for entries or panes, MUST NOT let dividers be dragged, and MUST disable Add pane on phones.

#### Scenario: Drag an entry onto a locked dashboard

- **GIVEN** the open dashboard is locked
- **WHEN** the user drags an entry from the entry browser over a graph
- **THEN** no drop target is shown, and dropping it doesn't change the graph

### Requirement: Explain locked dashboards

An empty pane on a locked dashboard MUST say the dashboard is locked and offer to unlock it instead of the Add widget prompt. A shortcut that would edit a locked dashboard MUST show a toast saying it's locked, with an Unlock button, instead of editing it.

#### Scenario: Split shortcut on a locked dashboard

- **GIVEN** the open dashboard is locked
- **WHEN** the user presses the Split right shortcut
- **THEN** no pane is split
- **AND** a toast says the dashboard is locked and offers Unlock

### Requirement: Undo on locked dashboards

Locking and unlocking MUST NOT be undo steps. While a dashboard is locked, undo and redo MUST NOT change it, and MUST show the same toast as other edits. Unlocking MUST keep the dashboard's undo history.

#### Scenario: Undo after locking

- **GIVEN** the user split a pane, then locked the dashboard
- **WHEN** the user presses Undo
- **THEN** the split stays, and a toast offers to unlock the dashboard
- **AND** after unlocking, Undo removes the split

### Requirement: Move panes

Users SHALL be able to drag a pane by its title, which shows a move icon and a background while hovered, empty panes included, and drop it on the half of another pane nearest the pointer. That half MUST be highlighted, moving between sides without animating. The dragged pane MUST go on that side, each taking half the space, and its sibling MUST take its old space. Sides where panes would end up too small MUST be shown as unavailable.

#### Scenario: Drag a pane's header on a phone

- **GIVEN** a dashboard with two panes in the phone layout
- **WHEN** the user drags the shown pane's header sideways
- **THEN** the other pane slides in instead of the pane moving, here or to a new dashboard

#### Scenario: Not enough room

- **GIVEN** a dashboard with four panes side by side
- **WHEN** the user drags one onto the left half of another
- **THEN** the half is shown as unavailable, and dropping there does nothing

#### Scenario: Move a pane beside another

- **GIVEN** a dashboard with a table on the left and a console above a swerve on the right
- **WHEN** the user drags the swerve's title onto the top half of the table
- **THEN** the swerve is above the table, and the console fills the right side

### Requirement: Other panes stay still while moving a pane

Other panes MUST NOT scroll or react to hovering while a pane is moved.

#### Scenario: Drag past a scrollable pane

- **GIVEN** a dashboard with two consoles
- **WHEN** the user drags one console near the bottom edge of the other
- **THEN** the other console doesn't scroll

### Requirement: Move a pane to a new dashboard

Dropping a pane on the sidebar's dashboards SHALL move it into a new dashboard. Dropping a dashboard's only pane there SHALL move the dashboard instead. A placeholder MUST show where the new dashboard will be added, following the pointer between dashboards and into folders, the same as dragging a dashboard.

#### Scenario: Split a pane into a new dashboard

- **GIVEN** a dashboard with two panes
- **WHEN** the user drags one pane's title between the first and second dashboards in the sidebar
- **THEN** a new dashboard with that pane is added between them
- **AND** the other pane fills the original dashboard

#### Scenario: Move a dashboard by its only pane

- **GIVEN** a dashboard with a single pane
- **WHEN** the user drags the pane's title between two other dashboards in the sidebar
- **THEN** the dashboard moves there

### Requirement: Close a dashboard

Closing a dashboard SHALL remove it from the sidebar without asking for confirmation, since it can be reopened. Closing a shared dashboard requires an active sharing connection, asks for confirmation, and removes it for everyone (see the shared-dashboards spec). Like browser tabs, middle-clicking a dashboard in the sidebar SHALL close it where closing is available.

#### Scenario: Close a dashboard

- **WHEN** the user closes a dashboard
- **THEN** it is removed from the sidebar

#### Scenario: Close the selected dashboard

- **GIVEN** the selected dashboard is not the only dashboard
- **WHEN** the user closes it
- **THEN** the dashboard below it in the sidebar is selected, or the one above it if it was last

#### Scenario: Close a new dashboard right away

- **GIVEN** the user opened a new dashboard from Settings
- **WHEN** the user closes it without selecting anything else first
- **THEN** Settings is shown again, like closing a browser tab returns to the tab that opened it
- **AND** if the user came from a dashboard that's since been closed, the neighboring dashboard is selected instead

### Requirement: Ungroup a folder

A folder's menu SHALL offer Ungroup dashboards, which removes the folder and puts the dashboards and folders in it where it was, in the same order. They MUST stay open and keep their names, colors and contents. Ungrouping a shared folder MUST do the same for everyone. Ungrouping an empty folder MUST remove it.

#### Scenario: Ungroup a nested folder

- **GIVEN** a "Season" folder holding a "Week 1" folder and then dashboard C, with dashboard A and a "Practice" folder in "Week 1"
- **WHEN** the user chooses Ungroup dashboards on "Week 1"
- **THEN** "Season" holds A, "Practice" and C, in that order
- **AND** "Practice" keeps its dashboards

### Requirement: Close a folder

A folder's menu SHALL offer Close folder, which closes the folder and everything in it together, without asking for confirmation, so it can be reopened. Closing a shared folder requires an active sharing connection, asks for confirmation, and closes it for everyone (see the shared-dashboards spec). If the open dashboard was in the folder, the dashboard below the folder in the sidebar MUST be selected, or the one above it if it was last.

#### Scenario: Close a folder

- **GIVEN** a "Week 1" folder holding two dashboards and a "Practice" folder
- **WHEN** the user chooses Close folder on "Week 1"
- **THEN** "Week 1", its dashboards, and "Practice" are removed from the sidebar together

#### Scenario: Close the open dashboard's folder

- **GIVEN** a folder holding dashboards A and B, followed by C and D, with B open
- **WHEN** the user closes the folder
- **THEN** C is selected

### Requirement: Close several dashboards

Like browser tabs, a dashboard's menus SHALL offer to close every other dashboard, or every dashboard below it in the sidebar, including ones in collapsed folders. Folders MUST only close with them when they're left showing nothing. Each option MUST be disabled when there's nothing for it to close.

#### Scenario: Close other dashboards

- **WHEN** the user chooses Close other dashboards on a dashboard
- **THEN** every other dashboard is closed
- **AND** the remaining dashboard is selected

#### Scenario: Close dashboards below

- **WHEN** the user chooses Close dashboards below on a dashboard
- **THEN** every dashboard below it in the sidebar is closed
- **AND** if the selected dashboard was closed, that dashboard is selected

#### Scenario: Last dashboard in the list

- **GIVEN** a dashboard at the bottom of the sidebar
- **WHEN** the user opens its menu
- **THEN** Close dashboards below is disabled

#### Scenario: Only dashboard

- **GIVEN** a single dashboard
- **WHEN** the user opens its menu
- **THEN** Close other dashboards is disabled

### Requirement: Close all dashboards

Outside the phone layout, the divider above the Dashboards section SHALL end in a **Close all** button when the section has dashboards to close. On devices with hover, it SHALL only show while the divider is hovered or focused. **Close all** MUST close the section's dashboards and folders, leave shared dashboards open, and keep the open dashboard until it's the last one left in the section, so choosing it again closes that dashboard too.

#### Scenario: Dashboards in the phone sidebar

- **GIVEN** the phone layout and dashboards in the Dashboards section
- **WHEN** the user opens the sidebar
- **THEN** **Close all** is not available on the divider

#### Scenario: Close all on devices with hover

- **GIVEN** a device with hover outside the phone layout
- **WHEN** the divider above the Dashboards section is hovered or focused
- **THEN** **Close all** appears without animation
- **WHEN** the divider is neither hovered nor focused
- **THEN** **Close all** disappears without animation and the divider's line reaches its end

#### Scenario: Close all dashboards

- **GIVEN** a dashboard in the Dashboards section is open
- **WHEN** the user activates **Close all** on the divider above the Dashboards section
- **THEN** every other dashboard in the section is closed together
- **AND** shared dashboards stay open
- **WHEN** the user chooses Close all again
- **THEN** the open dashboard is closed too
- **AND** the main area shows a New dashboard prompt if no dashboards are left

#### Scenario: Close all with no local dashboard open

- **GIVEN** Settings or a shared dashboard is open
- **WHEN** the user chooses Close all
- **THEN** every dashboard in the Dashboards section is closed together
- **AND** shared dashboards stay open

### Requirement: Reopen closed dashboards

Like browser tabs, users SHALL be able to reopen the most recently closed dashboards and folders, back to where they were in the sidebar, including in the folder they were in. Dashboards and folders closed together MUST reopen together. When the folder something was in has since been closed, it MUST reopen where that folder was. Closed dashboards and folders MUST be remembered on the device, up to the last 25 closes.

#### Scenario: Reopen a dashboard

- **GIVEN** the user closed the second dashboard in the sidebar
- **WHEN** the user reopens closed dashboards
- **THEN** it is the second dashboard again
- **AND** it is selected

#### Scenario: Reopen dashboards closed together

- **GIVEN** the user chose Close dashboards below
- **WHEN** the user reopens closed dashboards
- **THEN** every dashboard that was below it is back

#### Scenario: Reopen a closed folder

- **GIVEN** the user closed a folder holding two dashboards and another folder
- **WHEN** the user reopens closed dashboards
- **THEN** the folder is back where it was, with everything that was in it

#### Scenario: Reopen after its folder was closed

- **GIVEN** the user closed a dashboard in a shared "Tuning" folder, and then a teammate closed "Tuning"
- **WHEN** the user reopens closed dashboards
- **THEN** the dashboard is back in the Shared section where "Tuning" was

#### Scenario: Reopen after a restart

- **GIVEN** the user closed a dashboard and restarted Studio
- **WHEN** the user reopens closed dashboards
- **THEN** the dashboard is back

### Requirement: Undo and redo

Users SHALL be able to undo and redo changes to the current dashboard, including its panes, widgets, divider positions, and name. Each dashboard MUST have its own history, kept until the tab or window is closed, including while the dashboard is closed. Like undo in collaborative editors, each tab or window MUST only undo its own changes, never changes made in another one. Undoing a change MUST also restore which pane was focused before it. Focusing a pane MUST NOT be a change of its own.

#### Scenario: Undo closing a pane

- **GIVEN** a dashboard with two panes
- **WHEN** the user closes a pane and then undoes
- **THEN** the pane is back with its widget, and focused

#### Scenario: Redo

- **GIVEN** the user undid splitting a pane
- **WHEN** the user redoes
- **THEN** the pane is split again

#### Scenario: Histories are per dashboard

- **GIVEN** the user changed dashboard A and then switched to dashboard B
- **WHEN** the user undoes
- **THEN** only dashboard B's changes are undone

#### Scenario: Undo in a reopened dashboard

- **GIVEN** the user removed every pane from a dashboard and then closed it
- **WHEN** the user reopens it and undoes
- **THEN** its last removed pane is back

#### Scenario: Undo in another tab

- **GIVEN** Studio is open in two tabs
- **WHEN** the user splits a pane in one tab and undoes in the other
- **THEN** the split is kept in both tabs

### Requirement: Edit in several tabs

Dashboards SHALL stay the same in every open Studio tab and window. Changes made to a dashboard in several tabs at once MUST all be kept.

#### Scenario: Edit in two tabs at once

- **GIVEN** Studio is open in two tabs
- **WHEN** the user adds a widget to a pane in one tab while renaming the dashboard in the other
- **THEN** both tabs show the renamed dashboard with the new widget

### Requirement: Pane layout

A dashboard SHALL be a layout of panes, each holding exactly one widget. Users MUST be able to split panes horizontally or vertically, resize them, and close them. A pane's Close pane button MUST be shown disabled while it can't be closed, and only hidden for panes that can never be closed. Resizing MUST NOT make a pane narrower or shorter than a quarter of the dashboard, or than 200 by 120 pixels unless the dashboard is too small for each pane to be that size.

#### Scenario: First widget fills the dashboard

- **GIVEN** an empty dashboard
- **WHEN** the user adds a widget
- **THEN** the widget fills the whole dashboard area

#### Scenario: Split a pane

- **WHEN** the user splits a pane vertically
- **THEN** the pane is divided into two side-by-side panes
- **AND** the divider between them can be dragged to resize

#### Scenario: Animate splitting and closing panes

- **WHEN** the user splits a pane right
- **THEN** the new pane grows in from the right edge as the divider slides to the middle
- **AND** a closed pane shrinks away as the remaining pane expands into its space
- **AND** splitting or closing a pane beside others animates the same way, ex. splitting one of two side-by-side panes down
- **AND** the other panes resize as the divider moves, so they stay next to the pane growing in or shrinking away
- **AND** every pane keeps showing its widget throughout, including when the animation finishes, instead of the widget starting over, ex. a 3D field going blank until it draws again
- **AND** panes appear and disappear instantly when the system is set to reduce motion

#### Scenario: Resize a pane holding a split

- **GIVEN** a pane split into two columns, beside another pane
- **WHEN** the user drags the divider to shrink the split pane
- **THEN** it stops once each column is a quarter of the dashboard's width

#### Scenario: Resize a pane in a narrow dashboard

- **GIVEN** a dashboard 600 pixels wide with two panes side by side
- **WHEN** the user drags the divider between them
- **THEN** it stops once a pane is 200 pixels wide

#### Scenario: Divider that can't move

- **GIVEN** a dashboard with four panes side by side
- **WHEN** the user hovers a divider between them
- **THEN** it isn't highlighted and doesn't show a resize cursor

#### Scenario: Close a pane

- **WHEN** the user closes one of two panes
- **THEN** the remaining pane expands to fill the space

#### Scenario: Middle-click a pane header

- **WHEN** the user middle-clicks the header of one of two panes
- **THEN** that pane is closed

#### Scenario: Only empty pane

- **GIVEN** a dashboard with one empty pane
- **THEN** its Close pane button is shown disabled

### Requirement: Pane sizes

Splitting a pane in the same direction as the panes beside it SHALL add a pane to that row or column rather than splitting the pane in two. A split MUST NOT add a fifth pane to a row or column. Panes the user hasn't resized MUST share their row or column's space evenly, while resized panes keep their size, and splitting a resized pane MUST share its size with the new pane. Releasing a divider close to where it would be with the panes beside it sharing their space evenly MUST snap it there.

#### Scenario: Split a pane again

- **GIVEN** a dashboard with one pane
- **WHEN** the user presses ⌘D three times
- **THEN** the dashboard has four equal panes side by side

#### Scenario: Split a full column

- **GIVEN** the user has just split a dashboard into four stacked panes
- **WHEN** the user tries to split any of those panes down again
- **THEN** Split down is disabled in the pane header and context menu, and its shortcut does nothing
- **AND** the panes can still be split to the right

#### Scenario: Split a resized pane

- **GIVEN** two panes side by side, resized to 40% and 60% of the dashboard's width
- **WHEN** the user splits the right pane right
- **THEN** the panes are 40%, 30%, and 30% of the width

#### Scenario: Snap a divider

- **GIVEN** two panes side by side
- **WHEN** the user drags the divider between them and releases it a few pixels from the middle
- **THEN** it snaps to the middle, and the panes share their space evenly again

#### Scenario: Reset a divider

- **WHEN** the user double-clicks the divider between two panes
- **THEN** the two panes share their space evenly again

### Requirement: Split directions and balancing

Split left and Split up SHALL put the new pane before the focused pane instead of after it. Split best fit MUST split along the focused pane's longer side, or its shorter side when that row or column is full. Balance splits MUST undo every resize in the dashboard, so all of its panes share their space evenly, and MUST only be available while the dashboard has a resized pane.

#### Scenario: Split a pane left

- **GIVEN** a dashboard with one pane
- **WHEN** the user presses ⇧⌘←
- **THEN** a new empty pane appears to the left of it and is focused

#### Scenario: Split a wide pane best fit

- **GIVEN** a dashboard with one pane, wider than it is tall
- **WHEN** the user presses ⌘↩
- **THEN** the pane splits to the right

#### Scenario: Balance splits

- **GIVEN** two columns of two panes, with dividers dragged away from the middle
- **WHEN** the user chooses Balance splits in the command palette
- **THEN** all four panes are the same size

### Requirement: Divider snapping

Dragging a divider close to a parallel divider elsewhere in the dashboard SHALL snap it in line with that divider. Both dividers MUST be highlighted while it's held there.

#### Scenario: Line up a divider with another

- **GIVEN** two rows of two panes, with the bottom row's divider dragged to the right
- **WHEN** the user drags the top row's divider within a few pixels of the bottom row's
- **THEN** it snaps in line with it and both dividers are highlighted
- **AND** it stays in line once it's released

### Requirement: Dividers in line

Dividers that look like one line, parallel and in line with only a divider across them between their ends, SHALL move together. Hovering a divider MUST highlight the others that move with it. Dragging one MUST move them all to the same place, only as far as every pane beside them can shrink, and releasing it MUST be one undo step. Double-clicking one MUST reset them all. Holding Alt while starting to drag or double-clicking MUST only affect the divider under the pointer.

#### Scenario: Resize two rows at once

- **GIVEN** two columns of two panes
- **WHEN** the user drags the divider between the left column's panes down
- **THEN** the right column's divider moves down with it

#### Scenario: Resize one row on its own

- **GIVEN** two columns of two panes
- **WHEN** the user holds Alt and drags the divider between the left column's panes down
- **THEN** only the left column's divider moves
- **AND** once it's dragged back in line with the right column's divider, they move together again

### Requirement: Zoom pane

Users SHALL be able to zoom a pane so it fills the dashboard, hiding the other panes until it's restored. Zooming MUST slide the other panes off the dashboard, away from the zoomed pane, and restoring MUST slide them back. Panes on the same side of the zoomed pane MUST move together, however the dashboard is split. Splitting or closing any pane MUST restore the other panes. Zooming MUST NOT be an undo step, and a dashboard MUST stay zoomed when it's reopened.

#### Scenario: Zoomed dashboard on a phone

- **GIVEN** a dashboard with a pane zoomed in the docked layout
- **WHEN** the user opens it in the phone layout
- **THEN** its panes can be switched between as usual, and no Zoom pane or Restore pane button is offered
- **AND** the pane is still zoomed when the dashboard is opened in the docked layout again

#### Scenario: Zoom a pane

- **GIVEN** a dashboard with two panes
- **WHEN** the user presses Zoom pane in the first pane's header
- **THEN** the first pane grows to fill the dashboard as the second pane slides away beside it
- **AND** its header only shows its widget's buttons, a highlighted Restore pane button, and close

#### Scenario: Restore a zoomed pane

- **GIVEN** a zoomed pane
- **WHEN** the user presses Restore pane or ⇧⌘↩
- **THEN** the other panes slide back in to their previous sizes
- **AND** the restored pane shrinks back to its previous size beside them

#### Scenario: Restore the right-most of four panes

- **GIVEN** four panes side by side, the right-most one zoomed
- **WHEN** the user restores it
- **THEN** the other three panes slide in from the left together

#### Scenario: Only pane

- **GIVEN** a dashboard with one pane
- **THEN** Zoom pane is disabled

#### Scenario: Split a zoomed pane

- **GIVEN** a zoomed pane
- **WHEN** the user presses ⇧⌘D
- **THEN** the other panes are restored and the pane splits down
- **AND** the pane shrinks into its place above the new pane as the other panes slide back in

### Requirement: Empty states

Studio SHALL guide users from empty states to a usable dashboard.

#### Scenario: First launch

- **WHEN** a user opens Studio for the first time
- **THEN** Studio creates one empty dashboard
- **AND** the native phone apps show it in the dashboard list while other layouts open it

#### Scenario: Empty pane

- **GIVEN** a pane with no widget
- **THEN** it shows an Add widget prompt with a two-column grid of tiles, one per widget type
- **AND** clicking a tile adds that widget to the pane

#### Scenario: Double-click an empty pane

- **GIVEN** a pane with no widget
- **WHEN** the user double-clicks the pane outside the widget tiles
- **THEN** an empty graph is added to the pane

#### Scenario: Add a widget with its key

- **GIVEN** the focused pane has no widget
- **WHEN** the user presses `S`
- **THEN** a swerve widget is added to the pane
- **AND** each widget tile shows its key, ex. `G` for graph, `T` for table, and `S` for swerve, except the controller, which has none

#### Scenario: No dashboards

- **GIVEN** the user has closed every dashboard
- **THEN** the main area shows a New dashboard prompt

### Requirement: Local persistence

Every dashboard change, and every change to the sidebar's order and folders, MUST be saved on the device immediately, so dashboards survive reloads, restarts, and crashes.

#### Scenario: Survive a crash

- **GIVEN** the user split a pane and bound a widget
- **WHEN** the app crashes and is reopened
- **THEN** the dashboard has the split pane and binding

### Requirement: Shared across windows

Dashboards, their order and folders, which folders are collapsed, and closed dashboards MUST be shared by every open Studio tab or window on the device. A change in one MUST appear in the others immediately, without overwriting changes made elsewhere.

#### Scenario: Edit in another tab

- **GIVEN** Studio is open in two tabs
- **WHEN** the user renames a dashboard in one tab and splits a pane in the other
- **THEN** both tabs show the renamed dashboard with the split pane

### Requirement: Dashboard context menu

Right-clicking a dashboard in the sidebar SHALL open a context menu with Rename, Duplicate, Lock dashboard (Unlock dashboard while locked), Move to, Close dashboard, Close other dashboards, and Close dashboards below. The menu SHALL offer Copy link only for Cloud dashboards. Copy link, Copy image, and Export video, when available, MUST appear in the same group, separate from other commands. A dashboard selected along with others SHALL show the selection's menu instead.

#### Scenario: Close from the context menu

- **WHEN** the user right-clicks a dashboard and chooses Close dashboard
- **THEN** it is closed the same way as any other dashboard close

### Requirement: Folder context menu

Right-clicking a folder, or its `…` button, SHALL open a menu starting with its colors, then Rename and Lock dashboards (Unlock dashboards), then New dashboard and New folder, which add them to the top of the folder, and Move to, then Ungroup dashboards, and Close folder last.

#### Scenario: New dashboard in a folder

- **GIVEN** a collapsed folder
- **WHEN** the user chooses New dashboard in its menu
- **THEN** the folder expands, and an empty dashboard is added to its top and opened

### Requirement: Dashboards section menu

Right-clicking the divider above the Dashboards section or blank space in the dashboard list SHALL open a section menu. The menu SHALL offer **New dashboard**, **New folder**, and **Reopen closed dashboard**. Reopen MUST be disabled when there's nothing to reopen. Right-clicking a dashboard MUST still open its own menu.

#### Scenario: New folder in Shared

- **GIVEN** sharing is available
- **WHEN** the user right-clicks blank space in the Shared section and chooses **New folder**
- **THEN** an empty shared folder is added to the top of the Shared section

#### Scenario: Reopen the last closed dashboard from an empty list

- **GIVEN** the user closed the last dashboard
- **WHEN** the user right-clicks the divider above the Dashboards section and chooses **Reopen closed dashboard**
- **THEN** the closed dashboard reopens without requiring a shortcut

### Requirement: Cloud dashboard links

For a Cloud dashboard, Copy link SHALL copy a stable link to the shared dashboard. The link MUST identify the dashboard by its opaque ID and MUST NOT contain dashboard contents or decryption keys. Opening it MUST NOT grant team membership or dashboard access. Studio MUST NOT generate or import dashboard snapshot URLs or publish a local or robot-only dashboard as a side effect of copying a link.

#### Scenario: Open a Cloud dashboard link

- **GIVEN** a member copies a link to their team's Cloud dashboard
- **WHEN** a teammate with access opens it on a device that hasn't synced that dashboard yet
- **THEN** Studio opens the shared dashboard without creating a local copy

#### Scenario: Sign in from a Cloud dashboard link

- **GIVEN** a signed-out teammate opens a Cloud dashboard link
- **WHEN** they sign in using the form on the link page
- **THEN** Studio opens the shared dashboard without asking them to reopen the link

#### Scenario: Open a Cloud dashboard link without access

- **GIVEN** a person is not a member of the team that owns a Cloud dashboard
- **WHEN** they open its link
- **THEN** Studio does not open the dashboard, reveal its protected data, or join the team for them

#### Scenario: Open an invalid or unsupported link

- **WHEN** someone opens an invalid or unsupported dashboard link
- **THEN** Studio explains that the link could not be opened and offers a way back to the dashboards without adding one

### Requirement: Open dashboard links in the desktop app

The desktop app SHALL open Cloud dashboard links subject to the same access checks as the web app. Opening a Cloud dashboard link in a desktop browser SHALL also offer to open it in the desktop app. Browsers that do nothing when no app handles the URL SHALL ask right away. Other browsers show an error to users without the desktop app, so they MUST only ask after the user chooses Open in a toast. Mobile browsers MUST NOT offer it.

#### Scenario: Open a link in the browser with the desktop app installed

- **GIVEN** the desktop app is installed
- **WHEN** the recipient opens a dashboard link in a desktop Chromium browser
- **THEN** the browser offers to open it in the desktop app, which opens the dashboard
- **AND** the dashboard also opens in the browser, in case they decline

#### Scenario: Open a link in Safari or Firefox

- **WHEN** the recipient opens a dashboard link in desktop Safari or Firefox
- **THEN** the dashboard opens in the browser
- **AND** a toast offers to open it in the desktop app, which asks the browser to open it there only if they choose Open

#### Scenario: Open a link in the browser without the desktop app

- **GIVEN** the desktop app isn't installed
- **WHEN** the recipient opens a dashboard link in the browser
- **THEN** the dashboard opens in the browser without any error

### Requirement: Focused pane

The pane the user last clicked or interacted with SHALL be the focused pane. The focused pane MUST NOT be outlined. In the docked layout, showing its header controls is the only indication.

#### Scenario: Focus follows interaction

- **GIVEN** a dashboard with two panes
- **WHEN** the user clicks inside the second pane
- **THEN** the second pane becomes focused and its header buttons stay shown

### Requirement: Pane header controls

A pane's header buttons, like Edit entries, split, and close, SHALL only be shown while the pane is hovered or focused in the docked layout. Hidden buttons MUST NOT take space from the title. If the title doesn't fit, its end SHALL fade out. In the phone layout, the header MUST always show its widget's buttons and Close, without split or zoom buttons, since the pane bar adds panes (see Panes on phones).

#### Scenario: Pane header on a phone

- **GIVEN** a graph pane in the phone layout
- **THEN** its header shows Edit entries and Close
- **AND** it has no Split right, Split down, or Zoom pane buttons

#### Scenario: Unfocused pane

- **GIVEN** a dashboard in the docked layout with two panes, the first focused
- **WHEN** the user isn't hovering the second pane
- **THEN** the second pane's header buttons are hidden, and the first pane's are shown
- **AND** the second pane's title can use the space its buttons would have taken

#### Scenario: Hover an unfocused pane

- **GIVEN** a dashboard in the docked layout with two panes, the first focused
- **WHEN** the user hovers the second pane
- **THEN** the second pane's header buttons are shown

### Requirement: Pane context menu

Right-clicking or long-pressing a pane SHALL open a context menu with Split right, Split down, Zoom pane (Restore pane while zoomed), Change widget (Add widget in an empty pane), Edit entries, and Close, plus actions supplied by its widget. On a locked dashboard, it MUST omit editing commands and offer Unlock dashboard only where editing is allowed. The phone layout MUST leave out Zoom pane. The pane header MUST NOT have a button that opens this menu.

#### Scenario: Split from the context menu

- **WHEN** the user right-clicks a pane and chooses Split right
- **THEN** the pane is split into two side-by-side panes

#### Scenario: Change widget

- **WHEN** the user right-clicks a pane with a console and chooses Change widget
- **THEN** the user can pick a different widget type for that pane

#### Scenario: Add widget from the context menu

- **WHEN** the user right-clicks an empty pane and chooses Add widget, then Graph
- **THEN** the pane shows a graph

#### Scenario: Change widget with its key

- **GIVEN** the user opened a pane's context menu and Change widget is expanded
- **WHEN** the user presses `S`
- **THEN** the pane's widget changes to swerve and the menu closes
- **AND** each widget type in Change widget shows its key, the same keys as the Add widget tiles

### Requirement: Panes on phones

In the phone layout (see app-shell), a dashboard SHALL show only its focused pane, filling the dashboard area. Panes MUST be ordered left before right and top before bottom, finishing each side of a split first. Changes on a phone MUST change the layout the docked layout shows. A pane switched away from and back MUST show as it was. Closing the shown pane MUST show the pane before it, or the one after it if it was first.

#### Scenario: Open a split dashboard on a phone

- **GIVEN** a dashboard with a field on the left and a graph above a table on the right, the graph focused
- **WHEN** the user opens it in the phone layout
- **THEN** the graph fills the dashboard area
- **AND** switching through its panes goes field, graph, table

#### Scenario: Come back to a pane

- **GIVEN** a field pane in the phone layout, orbited to look at the robot from the side
- **WHEN** the user switches to the next pane and back
- **THEN** the field shows the same view, without going blank first

#### Scenario: Close the shown pane

- **GIVEN** a dashboard with a field, a graph, and a table, showing the graph in the phone layout
- **WHEN** the user taps Close in the graph's header
- **THEN** the field is shown

### Requirement: Preserve pane sizes on phones

The phone layout SHALL preserve saved split sizes and use them in the minimap. It MUST NOT offer divider resizing or a command to balance the layout.

#### Scenario: Open a dashboard sized on a larger screen

- **GIVEN** the first pane occupies three quarters of a row
- **WHEN** the user switches panes on a phone
- **THEN** the minimap shows that proportion and the saved sizes stay unchanged

### Requirement: Separate panes on tablets

When a native app shows several panes together, it SHALL separate them with visible gaps and MUST NOT show divider handles or resize panes outside Resize mode. Dragging near a pane's edge often scrubs a graph or pans a field, and touch has no hover to show where a divider is, so people would drag handles by accident if they were always active. The web and desktop apps keep dividers that can always be dragged.

#### Scenario: Scrub near a divider

- **GIVEN** a graph beside a field on a tablet, outside Resize mode
- **WHEN** the user drags across the graph's edge
- **THEN** the panes keep their sizes and no handles are shown

### Requirement: Zoom panes on tablets

On tablets, native apps MUST slide panes when zooming, restoring, or zooming another pane, as on the web (see Zoom pane), unless motion is reduced. Everything in a pane MUST slide together with it, including the parts the apps draw themselves: headers, notes, and empty pane contents. Those parts MUST NOT blink or jump when a slide starts or ends.

#### Scenario: Restore a widget beside a 3D view on a tablet

- **GIVEN** a console beside a robot widget with its camera turned, on a tablet
- **WHEN** the user zooms the console and restores it
- **THEN** the robot is shown again from the same angle

#### Scenario: Zoom a widget beside an empty pane on a tablet

- **GIVEN** a graph, a field, and an empty pane side by side in a native app
- **WHEN** the user taps Zoom pane in the graph's header
- **THEN** the graph grows to fill the dashboard as the field and the empty pane slide away together, each with its header or contents
- **AND** tapping Restore pane slides them back in at their previous sizes

#### Scenario: Split a zoomed pane on a tablet

- **GIVEN** a zoomed graph beside notes in a native app
- **WHEN** the user chooses Split right from the dashboard menu
- **THEN** all the panes are shown in their places without sliding, with their headers

#### Scenario: Zoom with reduced motion on a tablet

- **GIVEN** a graph beside notes in a native app, with **Reduce motion** on
- **WHEN** the user taps Zoom pane in the graph's header
- **THEN** the graph fills the dashboard without sliding

### Requirement: Zoom from the dashboard menu on tablets

On tablets, the dashboard menu in native apps SHALL offer Zoom pane, or Restore pane while zoomed, because empty panes and notes have no header. Selecting another pane from the menu or the entry browser while one is zoomed MUST zoom the selected pane.

#### Scenario: Zoom notes on a tablet

- **GIVEN** a graph beside notes in a native app, with the notes selected
- **WHEN** the user chooses Zoom pane from the dashboard menu
- **THEN** the notes fill the dashboard, and the menu offers Restore pane even if the dashboard is locked

### Requirement: Resize mode on tablets

In native apps, the dashboard menu SHALL offer **Resize panes** while the dashboard is unlocked and shows several panes, unless one is zoomed. Resize mode SHALL show a handle on every divider that can move, including those in nested splits, and MUST keep touches from reaching the widgets. The toolbar SHALL offer Undo, Redo, and **Done** in place of its usual actions. When no divider can move, it MUST say there isn't enough room.

#### Scenario: Resize nested panes on a tablet

- **GIVEN** a field beside a column that holds a graph above two smaller panes
- **WHEN** the user chooses **Resize panes** and drags the handle beside the field
- **THEN** the field and the column resize as the finger moves, and the panes in the column keep their proportions
- **AND** tapping Undo restores the sizes from before the drag while Resize mode stays open

### Requirement: Resize handles on tablets

Handles MUST follow the same limits, snapping, and linked dividers as on the web, and double-tapping one MUST let the panes beside it share their space evenly. Dragging one MUST resize the panes without restarting their widgets, and releasing it MUST save one undo step. Sizes MUST be saved as shares of the dashboard, so they carry over to other devices. Screen readers MUST be able to name and move each handle.

#### Scenario: Open the dashboard on another device

- **GIVEN** the user resized a pane to 70% of a shared dashboard's width on a tablet
- **WHEN** a teammate opens the dashboard on the desktop app
- **THEN** the pane takes 70% of the width

### Requirement: Leave Resize mode

Resize mode MUST end when the user taps Done, goes back on Android, or opens another dashboard. It MUST also end when the dashboard is locked, is left with one pane, or no longer fits its panes together.

#### Scenario: Dashboard locked during Resize mode

- **GIVEN** Resize mode is open on a shared dashboard
- **WHEN** a teammate locks the dashboard
- **THEN** the handles disappear and **Resize panes** is no longer offered

#### Scenario: Narrow the window during Resize mode

- **GIVEN** Resize mode is open
- **WHEN** the window becomes too narrow to show the panes together
- **THEN** Resize mode ends and the pane switcher appears

### Requirement: Swipe between panes on phones

Swiping sideways on the dashboard title in native apps or the shown pane's header on the web SHALL switch to the pane beside it, while swipes on a widget's content MUST go to the widget. The panes MUST follow the finger and switch once released past halfway or flicked, otherwise sliding back. Swiping past the first or last pane MUST resist the finger instead of wrapping around. Swipes MUST NOT start at the screen's edge (see app-shell), and panes MUST switch without sliding when reducing motion.

#### Scenario: Swipe to the next pane

- **GIVEN** a dashboard with a field and a graph, showing the field in the phone layout
- **WHEN** the user swipes left on the field's header
- **THEN** the graph slides in from the right as the field slides out, following the finger
- **AND** once released, the graph is shown and focused

#### Scenario: Change your mind mid-swipe

- **GIVEN** a dashboard with a field and a graph, showing the field in the phone layout
- **WHEN** the user drags the field's header a third of the way left and lets go slowly
- **THEN** the field slides back and stays shown

#### Scenario: Swipe past the last pane

- **GIVEN** the last pane is shown in the phone layout
- **WHEN** the user swipes left on its header
- **THEN** it moves less than the finger and settles back once released

#### Scenario: Pan a graph on a phone

- **GIVEN** a graph pane in the phone layout, beside other panes
- **WHEN** the user drags sideways across the plot
- **THEN** the graph pans and the same pane stays shown

### Requirement: Native widget options

When a native app displays one pane at a time, it SHALL omit the widget header and show Widget options in the native toolbar only if the displayed widget has options. When multiple panes are visible together, the app SHALL draw each widget's header with native controls: its icon, its name, Widget options if it has options, and Zoom pane. A pane too narrow for the name SHALL show only the icon. Empty panes and notes have no header.

#### Scenario: Switch widgets while options are open

- **GIVEN** a graph and a field in a phone dashboard
- **WHEN** the user opens Widget options for the graph and switches to the field
- **THEN** the graph options close and the toolbar opens the field options

#### Scenario: Widget headers on a tablet

- **GIVEN** a controller widget set to port 1 beside a console in a native app
- **THEN** the controller's native header says "Controller 1" and has Widget options and Zoom pane
- **AND** the console's has only Zoom pane

#### Scenario: Another widget changes while options are open

- **GIVEN** a graph beside a field in a native app, with the graph's options open
- **WHEN** a teammate changes the field to another widget
- **THEN** the graph's options stay open

### Requirement: Native option controls

Native apps SHALL show a widget's options in the platform's own controls: a sheet on Android and iPhone, and a popover beside the button on iPad. The command palette SHALL open them the same way. They SHALL offer the same options as the web app, with the same Auto choices, limits, and error messages, and stay up to date while they're open.

#### Scenario: Options on a locked dashboard

- **GIVEN** a locked dashboard with a field, in a native app
- **WHEN** the user opens the field's options
- **THEN** each option shows its value without a control to change it, and a note says the dashboard is locked, with a button to unlock it

#### Scenario: Unlock from the options

- **GIVEN** the options of a widget on a locked dashboard, in a native app
- **WHEN** the user unlocks the dashboard from them
- **THEN** the options stay open, and can be changed

#### Scenario: Type an invalid value

- **GIVEN** the options of an LEDs widget with 10 columns, in a native app
- **WHEN** the user enters 0 for Columns
- **THEN** an error below the field says to enter a whole number, 1 or more, and the widget keeps 10 columns

#### Scenario: Choose a video file in the Android app

- **GIVEN** a video widget without a video and an open log, in the Android app
- **WHEN** the user chooses a video file from the widget or its options
- **THEN** the options close, and the widget shows the video in Sync mode

### Requirement: Save native option changes

Changing an option in a native app SHALL update the widget right away. Dragging a slider SHALL show each value in the widget, and MUST save only the last one. Quick changes MUST all be saved, and MUST NOT close the options. Closing the options MUST save a valid value that's still being typed.

#### Scenario: Tap a stepper quickly

- **GIVEN** the options of an LEDs widget with 10 columns, in a native app
- **WHEN** the user taps the button that increases Columns eight times, faster than the changes save
- **THEN** the options stay open, and the widget is saved with 18 columns

#### Scenario: Close the options while typing

- **GIVEN** the options of an LEDs widget with 10 columns, in a native app
- **WHEN** the user types 106 in Columns and closes the options
- **THEN** the options stay closed, and the widget is saved with 106 columns

### Requirement: Pane bar on phones

In the phone layout, a dashboard SHALL show a pane bar with its panes' widget icons in order and an Add pane button. The shown pane's icon MUST be highlighted, following swipes. The bar MUST NOT cover widgets. Tapping an icon MUST slide to its pane, and long-pressing one MUST do nothing. Icons that don't fit MUST fade at the bar's edges and scroll. For a single pane, the web bar MUST show only Add pane. Native apps MUST keep the selected icon beside Add pane.

#### Scenario: One pane in a native phone app

- **GIVEN** a dashboard with only a graph on an iPhone or Android phone
- **THEN** the pane bar shows the selected graph icon and Add pane

#### Scenario: One pane on the web

- **GIVEN** a dashboard with only a graph, in the phone layout
- **THEN** the pane bar shows Add pane without any pane icons

### Requirement: Pane bar placement on phones

On the web, the phone layout SHALL center the pane icons in the top bar to save vertical space. Both native apps SHALL keep the dashboard name in the top bar and center the pane switcher below playback with a separate Add pane button beside it.

#### Scenario: Several panes on the web

- **GIVEN** a dashboard with three panes in the web app's phone layout
- **THEN** the top bar shows the sidebar's button, the three pane icons centered on the screen, then Add pane and the entry browser's button
- **AND** the timeline bar holds only playback controls

#### Scenario: Several panes in the iOS app

- **GIVEN** a dashboard with three panes in the iOS app's phone layout
- **THEN** the bottom pane bar shows three pane icons with Add pane beside them
- **AND** the top bar shows the dashboard's name instead

#### Scenario: Several panes in the Android app

- **GIVEN** a dashboard with three panes and a log open on an Android phone
- **THEN** the top app bar shows the dashboard name
- **AND** the three pane tabs appear below playback with Add pane beside them

### Requirement: Scrub the pane bar

Dragging along the pane bar SHALL move the panes and both highlights with the finger, showing a pane fully while the finger is on its icon and part of each between two icons. Once released, the panes MUST settle on the pane whose icon is nearest. A drag near an end of an overflowing bar MUST scroll it.

#### Scenario: Scrub along the bar

- **GIVEN** a dashboard with five panes, showing the first in the phone layout
- **WHEN** the user slowly drags along the bar from the first icon to halfway between the second and third
- **THEN** the panes slide with the finger, showing half of the second pane and half of the third
- **WHEN** the user lets go
- **THEN** the panes settle on whichever of the two is nearest the finger, and it's focused

### Requirement: Add a pane on phones

The pane bar's Add pane SHALL split the shown pane right, following Pane sizes, or down when its row is full, and MUST be disabled when it can't be split either way. The new pane MUST be shown and focused.

#### Scenario: Add a pane on a phone

- **GIVEN** a dashboard with only a graph, in the phone layout
- **WHEN** the user taps Add pane
- **THEN** a new empty pane slides in with the Add widget prompt
- **AND** the bar shows a graph icon and a highlighted empty pane icon
- **AND** in the docked layout, the graph and the new pane are side by side, each taking half the width

#### Scenario: Add a pane to a full row

- **GIVEN** a dashboard with four panes side by side, in the phone layout
- **WHEN** the user taps Add pane
- **THEN** the shown pane is split down, and the new pane is shown

### Requirement: Pane minimap on phones

On phones, switching panes SHALL show a 16:10 minimap of the pane layout in the dashboard area's top right, with the active pane in the accent color. The highlight MUST follow the finger during a swipe. Tapping a pane button MUST move the highlight to that pane, sliding unless motion is reduced. The minimap MUST fade out about 1.5 seconds after the last switch and stay hidden with one pane or an open on-screen keyboard. Tapping the minimap MUST go to the pane under the tap.

#### Scenario: See where a pane is

- **GIVEN** a dashboard with a field on the left and a graph above a table on the right, in the phone layout
- **WHEN** the user taps the table's pane button while the graph is shown
- **THEN** the minimap shows a tall pane on the left and two stacked panes on the right, with the highlight sliding from the top right to the bottom right pane
- **AND** it fades out about 1.5 seconds later

#### Scenario: Follow a swipe on the minimap

- **GIVEN** the minimap is shown
- **WHEN** the user drags the shown pane's header a third of the way toward the next pane
- **THEN** the highlight sits a third of the way between the two panes

### Requirement: Native mobile dashboard actions

Both mobile apps SHALL group active pane and dashboard actions in one menu and keep widget options in the native toolbar. They MUST omit the dashboard search field and separate dashboard editor. Users MUST retain widget changes, entry editing, undo, redo, computed entry editing, naming, folders, duplication, locking, sharing and closing. Mobile MUST omit pane reordering, moving panes between dashboards, combining dashboards and clearing panes.

#### Scenario: Manage a dashboard from the viewer

- **WHEN** the user opens the viewer menu on an unlocked dashboard
- **THEN** the menu offers pane actions, Undo and Redo, and a Dashboard submenu
- **AND** adding folders or computed entries does not add rows to the first menu
- **WHEN** the dashboard is locked
- **THEN** the first menu offers Unlock dashboard
- **WHEN** the user opens the menu from the dashboard list
- **THEN** management actions appear directly

#### Scenario: Add and close panes

- **WHEN** only one pane is visible at a time
- **THEN** Add pane beside the switcher splits right, or down when the row is full, without a duplicate split command
- **WHEN** the layout displays panes together
- **THEN** users can split right or down from the menu
- **AND** the command palette also offers Split left, Split up, and Split best fit for the focused pane, and Balance splits while a pane is resized
- **WHEN** the user closes the final pane
- **THEN** the dashboard shows the empty widget picker

#### Scenario: Rename a dashboard in a native app

- **GIVEN** a dashboard with a suggested name
- **WHEN** the user chooses Rename
- **THEN** the name field is blank, with the suggested name as its placeholder
- **AND** saving it blank keeps the name following the dashboard's contents

#### Scenario: Organize folders in a native app

- **WHEN** the user opens a folder's menu
- **THEN** it offers New dashboard and New folder, which add to the top of that folder in its section and expand it
- **AND** New dashboard is left out for a linked robot's team dashboards when the user isn't on that team
- **WHEN** sharing is available and the user opens the Add menu
- **THEN** it offers New shared folder

#### Scenario: Put a dashboard in a new folder in a native app

- **GIVEN** a dashboard between two others in a "Season" folder
- **WHEN** the user chooses New folder with dashboard in its menu or the command palette and enters "Week 1"
- **THEN** "Week 1" takes the dashboard's place in "Season" and holds it

#### Scenario: Close a dashboard in a native app

- **WHEN** the user chooses Close dashboard for a dashboard on this device, in its menu or the command palette
- **THEN** it closes without asking, and Reopen closed dashboard brings it back
- **WHEN** the user chooses Close dashboard for a shared dashboard in either place
- **THEN** the app says it's removed for everyone with access, and closes it only once the user confirms
