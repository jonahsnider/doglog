# entry-browser Specification

## Purpose

Define the entry browser, a collapsible panel listing every entry in the visible sources as a searchable tree, used to find entries and drag them onto widgets.

## Requirements

### Requirement: Entry tree

The entry browser SHALL group all visible entries by path and show each entry's type and value at the cursor. Groups MUST start collapsed except Pinned, a lone top-level group, and any groups needed to show the immediate children of `/Telemetry`, `/NT:/Telemetry`, `/Robot`, `/RealOutputs`, `/AdvantageKit/RealOutputs`, or `/NT:/AdvantageKit/RealOutputs`, even when compacted.

#### Scenario: Nested entries

- **GIVEN** the source has `/Arm/Angle` and `/Arm/Velocity`
- **THEN** both appear under an expandable `Arm` group

#### Scenario: Robot group starts expanded

- **GIVEN** a log with entries under `/Robot`, controllers under `/DS:joystick0`, and NetworkTables under `/NT:`
- **WHEN** the user opens it
- **THEN** the `Robot` group is expanded, showing the groups and entries in it
- **AND** the controller and NetworkTables groups are collapsed

#### Scenario: Recorded telemetry starts expanded

- **GIVEN** a log with `/NT:/Telemetry/Arm/Angle`, `/NT:/Telemetry/Drive/Speed`, and `/NT:/FMSInfo/MatchTime`
- **WHEN** the user opens it
- **THEN** `NT:` and `Telemetry` are expanded so `Arm` and `Drive` are visible
- **AND** `FMSInfo` is collapsed

#### Scenario: Real outputs start expanded

- **GIVEN** a source with `/AdvantageKit/RealOutputs/Arm/Angle`, `/AdvantageKit/RealOutputs/Drive/Speed`, and entries under `/AdvantageKit/ReplayOutputs`
- **WHEN** the user opens it
- **THEN** `AdvantageKit` and `RealOutputs` are expanded so `Arm` and `Drive` are visible
- **AND** `ReplayOutputs` is collapsed

#### Scenario: Lone group starts expanded

- **GIVEN** a source where every entry is under `/Arm`
- **WHEN** the user opens it
- **THEN** the `Arm` group is expanded

#### Scenario: Live announcements

- **GIVEN** a live source is active
- **WHEN** a new topic is announced
- **THEN** it appears in the tree

#### Scenario: Narrow rows with long previews

- **GIVEN** an entry has a long name and a long value preview
- **WHEN** the user narrows the entry browser
- **THEN** the name and preview truncate as needed without overlapping

#### Scenario: No source

- **GIVEN** no source is open
- **THEN** the entry browser says there's no data source, with buttons to open a log and to connect

### Requirement: Recent sources

While no source is visible, the desktop and mobile entry browser SHALL show up to five recently opened files and five recent runs below Open log and Connect. Recently opened MUST use the command palette's labels, order and reopening behavior. Recent runs MUST use the Logs tab's merged local and Cloud runs with logs, independent of filters, newest first with undated runs last.

#### Scenario: Choose a recent run

- **GIVEN** six runs with logs and a newer video-only run
- **THEN** Recent runs shows the five newest runs with logs, even if a file also appears in Recently opened
- **AND** each row shows the runs table's badge, then the local start time and the event in secondary text when available, with the date on the right
- **AND** each row shows the approximate duration below the date when known, and the same file counts as the runs table below the time. A single log without video needs no count
- **AND** an undated run without a match uses its first log's filename
- **AND** See all opens Logs and only appears when more than five runs qualify

#### Scenario: Initial load and refresh

- **WHEN** a supported section first loads
- **THEN** skeleton rows reserve space, and existing rows stay visible during subsequent refreshes
- **AND** unsupported, empty or failed sections leave no heading or message

#### Scenario: Open from the entry browser

- **WHEN** the user chooses a file or run
- **THEN** it opens in the current workspace, with the same run selection, Alt/Option-click, download progress and error feedback as Logs
- **AND** while the row is still visible and opening, a spinner replaces its icon and only that row is disabled
- **AND** the entry tree replaces the lists when a source becomes visible

#### Scenario: Unreachable storage

- **GIVEN** the app cannot reach the team's storage
- **THEN** runs with local copies of any default logs still open those copies
- **AND** unavailable runs stay visible but cannot open, with a tooltip explaining why and a toast on tap

### Requirement: Entries from several sources

When several sources are visible, the entry browser SHALL list an entry once if any visible source has it, and MUST show its type and value at the cursor from the top visible source that has it. An entry that only some visible sources have MUST say which ones, ex. with a tooltip on a marker after its name. Entries with the same name but different types in different sources MUST be listed once with the type from the top source that has it.

#### Scenario: Entry in every source

- **GIVEN** `qual12.wpilog` and `qual13.wpilog` both have `/Arm/Angle`, with `qual12.wpilog` on top
- **THEN** `/Arm/Angle` is listed once, with its value from `qual12.wpilog`

#### Scenario: Entry in one source

- **GIVEN** the user is connected to the robot and opened `reference.wpilog`
- **AND** only `reference.wpilog` has `/Vision/Latency`
- **THEN** `/Vision/Latency` is listed with its value from `reference.wpilog`
- **AND** it's marked as only in `reference.wpilog`

### Requirement: Compact groups

A chain of groups that each only have one group in them SHALL be shown as one row labeled with their names, ex. `Drive/Modules`, including chains left by a search, except for the tops of pinned and hidden groups. Rows without children MUST show their type indicator where the chevron would be.

#### Scenario: Group with one group in it

- **GIVEN** the source has `/Drive/Modules/0/Speed` and `/Drive/Modules/1/Speed`, and nothing else under `/Drive`
- **THEN** one `Drive/Modules` row holds the `0` and `1` groups

### Requirement: Indent guides

While the entry browser is hovered, each level SHALL show a guide line under its group's chevron. The guide of the group holding the row last clicked or moved to with the keyboard, or of that row when it's an expanded group, MUST always be shown and stand out from the others.

#### Scenario: Active group's guide

- **GIVEN** the user clicked `/Drive/Modules/0/Speed`
- **WHEN** the pointer leaves the entry browser
- **THEN** only the guide under `0` is shown

### Requirement: Sticky parent groups

The groups containing the rows at the top of the list SHALL stick there while their rows scroll under them, and clicking a stuck group MUST scroll back to it.

#### Scenario: Scrolling through a large group

- **GIVEN** `/Drive/Modules` is expanded and has more rows than fit in the entry browser
- **WHEN** the user scrolls past the `Drive/Modules` row
- **THEN** `Drive/Modules` stays at the top of the list until its last row scrolls by

### Requirement: Array elements and struct fields

Each element of an array entry and each field of a struct or protobuf entry SHALL be listed under it as an entry of its own, named by its index or field name, so it can be found, dragged, and bound as if it was logged on its own. Elements of struct arrays and fields of nested structs and messages MUST be listed the same way, as deep as they go. Repeated fields of protobuf entries are arrays.

#### Scenario: One swerve module's speed

- **GIVEN** the source has `/Drive/ModuleStates` of type `struct:SwerveModuleState[]` with four modules
- **THEN** `/Drive/ModuleStates` has rows `0` through `3`, each with `speed` and `angle` rows
- **WHEN** the user drags `/Drive/ModuleStates/1/speed` onto a graph
- **THEN** the graph plots the second module's speed

#### Scenario: One element of a number array

- **GIVEN** the source has `/Shooter/Velocities` of type `double[]`
- **WHEN** the user double-clicks `/Shooter/Velocities/0`
- **THEN** the first element is added to the dashboard like a `double` entry

### Requirement: Array elements over time

An array SHALL list as many elements as the longest value logged so far, and an element MUST only have values from when the array was long enough to include it. Elements MUST have their array's unit.

#### Scenario: Live arrays get longer

- **GIVEN** a live source where `/Vision/TargetIds` has only had one element
- **WHEN** a value with three elements arrives
- **THEN** `/Vision/TargetIds/1` and `/Vision/TargetIds/2` appear in the tree

### Requirement: Long array values

An array's row SHALL show its value at the cursor when it fits in the row, and MUST otherwise show how many elements the value has, ex. `12 items`, instead of a truncated value.

#### Scenario: Short array

- **GIVEN** `/Vision/TargetIds` is `[4, 7]` at the cursor
- **THEN** its row shows `[4, 7]`

#### Scenario: Long array

- **GIVEN** `/Drive/ModuleStates` has four modules at the cursor
- **THEN** its row shows `4 items`

### Requirement: Color previews

The entry browser SHALL show a small swatch after a six-digit RGB hex color prefixed with `#`. The text and swatch MUST follow the cursor together. Array rows MUST keep their usual summaries.

#### Scenario: Color change

- **GIVEN** an entry changes from `#fab604` to `#000000`
- **WHEN** the cursor reaches the second sample
- **THEN** the row shows `#000000` with a black swatch

### Requirement: Compact struct previews

Known geometry and drivetrain structs SHALL show space-separated values with muted labels, up to two decimal places, and angles in degrees. `Pose3d` and `Transform3d` MUST show only X, Y, and yaw. `Rotation3d` MUST show only yaw. Compact previews MUST require matching schemas for the entire struct, including nested and omitted fields. Other structs MUST keep their existing previews unless they have a color preview. Field rows and bindings MUST stay unchanged.

#### Scenario: Geometry and drivetrain values

- **GIVEN** the following entries have their expected schemas
- **THEN** their rows use these labels and units for the example values

| Struct                                                               | Example preview      |
| -------------------------------------------------------------------- | -------------------- |
| `Twist2d`                                                            | `Δx=1 Δy=2 Δθ=-45°`  |
| `ChassisAccelerations`                                               | `ax=1 ay=2 α=90°/s²` |
| `SwerveModuleVelocity`                                               | `v=2.4 θ=45°`        |
| `DifferentialDriveWheelSpeeds` or `DifferentialDriveWheelVelocities` | `L=2.1 R=2.4`        |

#### Scenario: Chassis velocity

- **GIVEN** `/Drive/Speeds` has the expected `ChassisSpeeds` or `ChassisVelocities` schema
- **AND** its velocities at the cursor are 1.23 m/s along X, 0 m/s along Y, and -π/2 rad/s
- **THEN** its row shows `vx=1.23 vy=0 ω=-90°/s`

#### Scenario: Compact pose

- **GIVEN** `/Drive/Pose` has the expected `Pose2d`, `Translation2d`, and `Rotation2d` schemas
- **AND** its position is (12.34, 0) and its rotation is 56 degrees at the cursor
- **THEN** its row shows `x=12.34 y=0 θ=56°`

#### Scenario: 3D pose projected to the same preview

- **GIVEN** `/Drive/Pose` has the expected `Pose3d` and nested schemas
- **AND** its position is (12.34, 0, 2.5) and its yaw is -60 degrees at the cursor
- **THEN** its row shows `x=12.34 y=0 θ=-60°`
- **AND** expanding the pose still shows its full translation and rotation fields

#### Scenario: Different nested schema

- **GIVEN** `/Drive/Pose` uses the expected `Pose2d` schema but its `Rotation2d` schema declares `float value` instead of `double value`
- **THEN** its row shows named fields instead of the compact preview

### Requirement: Structs with one field

A struct with one field, like a Java enum logged as a struct or a `Rotation2d`, SHALL be shown as one row with its compact preview or the field's value instead of listing the field under it, nested as deep as single fields go. The row MUST still be the struct entry, except that dropping it on a widget that can't show the struct but can show the field, double-clicking it, and adding it from its context menu MUST use the field.

#### Scenario: Enum logged as a struct

- **GIVEN** the source has `/Arm/State` of type `struct:ArmState`, whose only field is `enum {STOWED=0, SCORING=1} int8 variant`
- **THEN** the `State` row shows the variant's value, with no `variant` row under it
- **WHEN** the user drags `State` onto a graph
- **THEN** the graph shows `/Arm/State/variant`

#### Scenario: Struct widgets still get the struct

- **GIVEN** the source has `/Drive/Heading` of type `struct:Rotation2d`
- **WHEN** the user drags `Heading` onto a table
- **THEN** the table shows `/Drive/Heading`

### Requirement: Edit with structs with one field

While editing a widget that accepts a struct's only field but not the struct, the field SHALL be shown in the struct's place, labeled with the struct's name.

#### Scenario: Edit a graph's entries

- **GIVEN** the source has `/Arm/State` of type `struct:ArmState`, whose only field is `variant`
- **WHEN** the user starts editing a graph's entries
- **THEN** a `State` row is shown, and checking it binds `/Arm/State/variant`

### Requirement: Keyboard navigation

The entry tree SHALL follow the WAI-ARIA tree view pattern: it MUST be a single tab stop, the arrow keys MUST move between rows and expand or collapse groups, and typing MUST focus the next row whose label starts with the typed text. Keyboard navigation MUST reach rows scrolled out of view. Space MUST NOT pick up a row to drag it or scroll the tree.

#### Scenario: Expand with the keyboard

- **GIVEN** the `Arm` group is focused and collapsed
- **WHEN** the user presses Right Arrow
- **THEN** `Arm` expands

#### Scenario: Jump to the last row

- **GIVEN** the tree has more rows than fit in the panel
- **WHEN** the user presses End
- **THEN** the last row is scrolled into view and focused

#### Scenario: Typeahead

- **WHEN** the user types "v" while `Arm` is expanded and `Arm/Angle` is focused
- **THEN** `Velocity` is focused

#### Scenario: Space outside editing

- **GIVEN** no widget's entries are being edited and `Arm/Angle` is focused
- **WHEN** the user presses Space
- **THEN** nothing happens, the tree keeps its scroll position and `Arm/Angle` stays focused

### Requirement: Search

The entry browser SHALL provide a search box that filters the tree by matching the query's characters in order against entry names, allowing separators like `/`, `_`, `-`, and spaces to be skipped. It MUST highlight matched characters in entry and group names. Struct and protobuf entries MUST also match by their type; primitive types MUST NOT match.

The search box SHALL show its `/` focus shortcut while it's empty and not focused.

Matching groups SHALL start expanded but MUST be collapsible.

#### Scenario: Search entries

- **WHEN** the user types "velocity"
- **THEN** only entries whose names match "velocity" and their parent groups are shown
- **AND** "Velocity" is highlighted in each matching entry

#### Scenario: Collapse a matching group

- **GIVEN** searching for "velocity" expands `Arm` and shows `Arm/Velocity`
- **WHEN** the user collapses `Arm`
- **THEN** `Arm` remains in the results with `Velocity` hidden
- **WHEN** the user reopens `Arm`
- **THEN** `Velocity` is shown again without changing the query

#### Scenario: Change or clear a search after collapsing a matching group

- **GIVEN** the user collapsed `Arm` while searching for "velocity"
- **WHEN** the user changes the search to "angle"
- **THEN** `Arm` starts expanded to show `Arm/Angle`
- **WHEN** the user clears the search
- **THEN** `Arm` returns to the state it had before searching

#### Scenario: Search with an abbreviation

- **GIVEN** the source has `/Swerve/ModuleStates` and `/Swerve/Module1/Current`
- **WHEN** the user types "swmodst"
- **THEN** `/Swerve/ModuleStates` is shown
- **WHEN** the user types "mod1"
- **THEN** `/Swerve/Module1/Current` is shown

#### Scenario: Search ignores separators

- **GIVEN** the source has `/Swerve/ModuleStates` and `/Swerve/module_states`
- **WHEN** the user types "SwerveModuleStates"
- **THEN** both entries are shown

#### Scenario: Search by struct type

- **GIVEN** the source has `/Drive/Pose` of type `struct:Pose2d`
- **WHEN** the user types "Pose2d"
- **THEN** `/Drive/Pose` is shown

### Requirement: Search arrays and structs

Array elements and struct fields SHALL NOT match a search when the query only matched the part of their name that's their array's or struct's name, and that array or struct matched too, so searching for an array doesn't list every element.

When an array or struct isn't in the tree but its elements or fields are, ex. while editing a widget that can't show it, its group MUST start collapsed in search results unless the query matched part of an element's or field's name below it.

#### Scenario: Search for an array

- **GIVEN** the source has `/Drive/ModuleStates` of type `struct:SwerveModuleState[]`
- **WHEN** the user types "modulestates"
- **THEN** `/Drive/ModuleStates` is shown without its modules
- **WHEN** the user types "modulestates 1 speed"
- **THEN** `/Drive/ModuleStates/1/speed` is shown

#### Scenario: Search for a group containing an array while editing

- **GIVEN** the source has `/Vision/botpose` of type `double[]` and the user is editing a graph, which can't show arrays
- **WHEN** the user types "vision"
- **THEN** the `botpose` group is shown collapsed
- **WHEN** the user types "vision botpose 2"
- **THEN** `/Vision/botpose/2` is shown

### Requirement: Collapsible panel

Outside the phone layout, the entry browser SHALL be a collapsible panel on the right side of the dashboard view, toggled by a button or keyboard shortcut, and its open state MUST persist. Users MUST be able to resize it by dragging the divider between it and the panes, and its width MUST persist.

#### Scenario: Toggle and remember

- **WHEN** the user collapses the entry browser and reopens Studio
- **THEN** the entry browser is still collapsed

#### Scenario: Resize the entry browser

- **WHEN** the user drags the divider between the panes and the entry browser
- **THEN** the entry browser's width changes
- **AND** the panes resize to fill the remaining space

#### Scenario: Reset the width

- **WHEN** the user double-clicks the divider between the panes and the entry browser
- **THEN** the entry browser returns to its default width

#### Scenario: Remember the width

- **WHEN** the user resizes the entry browser and reopens Studio
- **THEN** the entry browser has the same width

#### Scenario: Resize the window

- **WHEN** the user resizes the window
- **THEN** the entry browser keeps its width and the panes absorb the change

#### Scenario: Widen past the panes' minimum width

- **GIVEN** the desktop app
- **WHEN** the user drags the entry browser's divider toward the panes
- **THEN** it stops once the panes are at their minimum width (see the dashboards spec)

### Requirement: Full-screen entry browser on phones

In the phone layout (see app-shell), the entry browser SHALL start closed regardless of the saved docked layout, including each time the window enters the phone layout, like the sidebar. Its toggle MUST be available in the top bar where the entry browser is available. Opening or closing the full-screen entry browser MUST NOT change the saved docked layout, but leaving the phone layout while it's open MUST open the docked entry browser, still editing the same widget if it was.

#### Scenario: Browse entries on a phone

- **GIVEN** the user is viewing a dashboard in the phone layout
- **WHEN** the user taps the entry browser toggle
- **THEN** the entry browser covers the viewport without a resize divider
- **WHEN** the user taps the close button, or swipes the entry browser toward the edge it came from (see app-shell)
- **THEN** the dashboard is shown again

#### Scenario: Resize into the phone layout

- **GIVEN** the user opened the full-screen entry browser, then widened the window and collapsed the docked entry browser
- **WHEN** the user narrows the window into the phone layout again
- **THEN** the entry browser is closed
- **AND** widening the window again shows the docked entry browser as it was saved

#### Scenario: Resize out of the phone layout with the entry browser open

- **GIVEN** the docked entry browser is collapsed, and the user opened the full-screen entry browser in the phone layout
- **WHEN** the user widens the window out of the phone layout
- **THEN** the docked entry browser is open

### Requirement: Drag to bind

Users SHALL be able to drag entries from the entry browser onto widgets to bind them. With touch, a row MUST only be picked up after it's held, so swiping over rows scrolls or closes the entry browser instead. Dropping a group that isn't an entry itself SHALL bind the entries under it that the widget can show, including those under collapsed branches. It MUST honor the current search filter, skip entries the widget already shows, and bind the rest in one undoable change.

#### Scenario: Drag an entry

- **WHEN** the user drags `/Arm/Angle` onto a table
- **THEN** the table binds `/Arm/Angle`

#### Scenario: Drag a collapsed group

- **GIVEN** a table already shows `/Arm/Angle` and the collapsed `Arm` group also contains `/Arm/Wrist/Angle`
- **WHEN** the user drags `Arm` onto the table
- **THEN** the table adds `/Arm/Wrist/Angle` without duplicating `/Arm/Angle`

### Requirement: Type indicators

The entry browser SHALL show each entry's type as a compact icon that is visually distinct from its value, and MUST show the full type name in a tooltip.

#### Scenario: Integer entry

- **GIVEN** the source has an `int64` entry
- **THEN** its row shows an integer type icon instead of the text `int64`
- **AND** hovering the icon shows `int64`

#### Scenario: Struct entry

- **GIVEN** the source has a `struct:Pose2d` entry
- **THEN** its row shows a struct type icon
- **AND** hovering the icon shows `Pose2d`

#### Scenario: Embedded log entry

- **GIVEN** the source has a `log:hoot` entry
- **THEN** its row shows a file type icon
- **AND** hovering the icon shows `.hoot log`

### Requirement: Double-click to add

Double-clicking a bindable entry SHALL add it to the open dashboard using the entry's default widget. If the dashboard already has a widget of that type, the entry MUST be added to it instead of creating a new pane, preferring the focused pane's widget, unless that widget already shows the entry.

#### Scenario: Add to a matching widget

- **GIVEN** the focused pane shows a graph bound to `/Intake/HasGamePiece`
- **WHEN** the user double-clicks the boolean entry `/Arm/AtSetpoint`
- **THEN** the same graph shows both entries
- **AND** no new pane is created

#### Scenario: Already shown

- **GIVEN** the focused pane shows a graph bound to `/Arm/AtSetpoint`
- **WHEN** the user double-clicks `/Arm/AtSetpoint`
- **THEN** the graph still shows it once

#### Scenario: Add to a matching widget that isn't focused

- **GIVEN** the dashboard has a graph and a console, and the console's pane is focused
- **WHEN** the user double-clicks a boolean entry
- **THEN** the entry is added to the graph
- **AND** the graph's pane becomes focused

#### Scenario: Add to a dashboard without a matching widget

- **GIVEN** no pane shows the default widget for `/Arm/Angle`, and the focused pane has a widget
- **WHEN** the user double-clicks `/Arm/Angle`
- **THEN** the focused pane is split and the new pane shows the default widget for `/Arm/Angle`, bound to it

#### Scenario: Add to an empty dashboard

- **GIVEN** the open dashboard has a single empty pane
- **WHEN** the user double-clicks `/console`
- **THEN** the empty pane shows a console widget bound to `/console`

#### Scenario: Unsupported entry

- **WHEN** the user double-clicks an entry marked as unsupported
- **THEN** nothing is added

### Requirement: Known groups

The entry browser SHALL mark groups that a known device or library logs (controllers, Limelights, Systemcore, PhotonVision, Team 581's Spot and Trailblazer, and DogLog's tunable values) with an icon at the end of the group's row, where entries show their values, and MUST show what the group is in a tooltip. Brand logos MUST be drawn in a single color like the other icons.

#### Scenario: Limelight group

- **GIVEN** the source has entries in `/NT:/limelight-front`
- **THEN** the `limelight-front` row shows Limelight's logo at its end
- **AND** hovering the logo shows `Limelight`

#### Scenario: Systemcore group

- **GIVEN** the source has Systemcore's topics in `/Systemcore` (see the data-sources spec's Systemcore diagnostics)
- **THEN** the `Systemcore` row shows Limelight's logo at its end, since Limelight makes Systemcore
- **AND** hovering the logo shows `Systemcore`

#### Scenario: Controller groups

- **GIVEN** the source has WPILib's `/DS:joystick2` or AdvantageKit's `/AdvantageKit/DriverStation/Joystick2` entries
- **THEN** the group's row shows a controller icon, and hovering it shows `Controller 2`

#### Scenario: Team 581's libraries

- **GIVEN** the source has Spot's `/NT:/Spot` entries and Trailblazer's `/Robot/Trailblazer` entries
- **THEN** the `Spot` row shows Spot's logo, and the `Trailblazer` row shows a flame icon

#### Scenario: Tunable values

- **GIVEN** the source has tunable values in `/Tunables`, `/NT:/Tunables`, `/Tuning`, `/NT:/Tuning`, or from DogLog releases before 2027 in `/Tunable`, `/NT:/Tunable`, or `/Robot/Tunable`
- **THEN** the group's row shows a sliders icon

### Requirement: Renamed devices

The entry browser SHALL show the model and ID of a device renamed with a robot's `devices`, muted at the end of its group's row, and hovering it MUST say which robot named it. Searching for the model and ID MUST find the device.

#### Scenario: Renamed motor

- **GIVEN** a HOOT log where `TalonFX-11` is renamed `Shooter/Left` by the robot "581 2026"
- **THEN** the `Left` row shows `TalonFX-11`, muted
- **AND** hovering it says "581 2026" named it

#### Scenario: Search by ID

- **GIVEN** a HOOT log where `TalonFX-11` is renamed `Shooter/Left`
- **WHEN** the user searches for `talonfx11`
- **THEN** the `Shooter/Left` group and its entries are shown

### Requirement: Edit a widget's entries

The entry browser SHALL be able to edit one widget's entries, started from the widget's Edit entries button or context menu. While editing, its header MUST name the widget with a button that stops editing, the widget's pane MUST be marked, and its search box MUST be focused. Entries the widget doesn't accept, and groups left empty, MUST be hidden, with a note saying how many are hidden. A collapsed entry browser MUST open while editing and collapse again after.

#### Scenario: Only accepted entries

- **GIVEN** a source with `/Drive/Pose` of type `struct:Pose2d` and `/Arm/Angle` of type `double`
- **WHEN** the user starts editing a field widget's entries
- **THEN** the entry browser shows `/Drive/Pose`
- **AND** `/Arm` and `/Arm/Angle` are hidden

#### Scenario: Collapsed entry browser

- **GIVEN** the entry browser is collapsed
- **WHEN** the user starts editing a widget's entries, then stops
- **THEN** the entry browser opens, then collapses again

### Requirement: Start editing from a widget

Users SHALL also be able to edit a widget's entries by double-clicking its title, or by pressing ⌘E (Ctrl+E on Windows and Linux) to toggle editing the entries of the widget under the pointer. If no widget is under the pointer, the shortcut MUST target the focused widget. Neither action applies to widgets that don't accept entries.

#### Scenario: Double-click the title

- **WHEN** the user double-clicks a graph widget's title
- **THEN** the entry browser edits the graph's entries

#### Scenario: Hovered widget shortcut

- **GIVEN** another pane is focused
- **WHEN** the user presses ⌘E while hovering over a table
- **THEN** the table's pane gains focus and the entry browser edits the table's entries
- **AND** moving the pointer to the entry browser and pressing ⌘E again stops editing

#### Scenario: Focused widget shortcut

- **GIVEN** the focused pane has a table and the pointer is outside all widgets
- **WHEN** the user presses ⌘E
- **THEN** the entry browser edits the table's entries
- **AND** pressing ⌘E again stops editing

### Requirement: Toggle entries while editing

While editing a widget's entries, each entry the widget shows SHALL show a checkmark in place of its type indicator, so editing doesn't move the entries' names. Hovering or focusing any other entry MUST show an empty checkbox there. Clicking an entry, or pressing Space or Enter on it, MUST bind or unbind it, and unbinding MUST remove every binding of an entry bound more than once. Double-clicking MUST NOT add the entry to the dashboard, and entries MUST still be draggable.

#### Scenario: Bind by clicking

- **GIVEN** the entry browser is editing a table's entries
- **WHEN** the user clicks `/Arm/Angle`
- **THEN** the table shows `/Arm/Angle` and its row shows a checkmark instead of its type
- **WHEN** the user clicks `/Arm/Angle` again
- **THEN** the table stops showing it

#### Scenario: Bind an array element without binding the array

- **GIVEN** the widget accepts both `/Vision/Poses` and its individual elements
- **WHEN** the user binds `/Vision/Poses/0` but not `/Vision/Poses`
- **THEN** the element is checked and the array is partly checked
- **WHEN** the user toggles the array's row
- **THEN** the whole array is bound and checked, without changing the element's binding

### Requirement: Toggle groups while editing

While editing a widget's entries, each group that isn't an entry itself SHALL show a checkbox after its chevron, checked when the widget shows every entry in it and partly checked when it shows some. Checking it MUST bind every entry in the group, at any depth, that the widget accepts, and unchecking it MUST unbind them, as one change. Space on a focused group MUST toggle it too.

#### Scenario: Bind a group

- **GIVEN** the entry browser is editing a table's entries, and the source has `/Arm/Angle` and `/Arm/Wrist/Angle`
- **WHEN** the user checks the `Arm` group
- **THEN** the table shows both entries, and `Arm` is checked
- **WHEN** the user unchecks `/Arm/Angle`
- **THEN** `Arm` is partly checked

### Requirement: Toggle entries from search while editing

While editing a widget's entries, pressing Enter in the search box SHALL toggle the first matching entry, keeping the search.

#### Scenario: Bind from search

- **GIVEN** the entry browser is editing a console's entries
- **WHEN** the user types "msg" and presses Enter
- **THEN** the console shows the first entry matching "msg"
- **AND** the search stays "msg"

### Requirement: Active entries while editing

While editing a widget's entries, the entry browser SHALL list the entries the widget showed when editing started in an Active section at the top, labeled with their full paths, and MUST keep them in their places in the tree too. Unbinding an entry MUST keep it in the Active section until editing stops or switches widgets. The groups leading to those entries MUST be expanded when editing starts. Entries the widget shows MUST be colored, and groups containing them MUST be marked with a dot.

#### Scenario: Active section

- **GIVEN** a graph bound to `/Arm/Angle`
- **WHEN** the user starts editing the graph's entries
- **THEN** `/Arm/Angle` is listed in the Active section, checked
- **AND** the `Arm` group is expanded, showing `Angle` checked
- **WHEN** the user unbinds `/Arm/Angle`
- **THEN** it stays in the Active section, unchecked

#### Scenario: Collapsed group with an active entry

- **GIVEN** the entry browser is editing a widget that shows `/Arm/Angle`
- **WHEN** the user collapses the `Arm` group
- **THEN** the `Arm` group is marked with a dot

### Requirement: Stop editing

Editing a widget's entries SHALL stop when the user presses Esc, presses the header's stop button, the widget's Edit entries button, or ⌘E, closes the widget's pane, changes it to a widget that doesn't accept entries, or opens another dashboard. Focusing another pane MUST switch to editing its widget's entries, keeping the search, or stop editing if its widget doesn't accept entries.

#### Scenario: Switch widgets

- **GIVEN** the entry browser is editing a table's entries with the search "arm"
- **WHEN** the user clicks a field widget in another pane
- **THEN** the entry browser edits the field's entries, still searching "arm"

#### Scenario: Focus a notepad

- **GIVEN** the entry browser is editing a widget's entries
- **WHEN** the user clicks a notepad
- **THEN** editing stops

### Requirement: Hidden metadata

Entries and groups whose names start with a dot SHALL start in Hidden. A dot-prefixed group moves with its contents. Users MUST be able to unhide or pin them across launches. Search SHALL expand Hidden when it contains matches.

#### Scenario: Find hidden metadata

- **GIVEN** a log with `/Alerts/errors`, `/Alerts/.type` and `/.metadata/version`
- **THEN** only `errors` appears under `Alerts` and Hidden lists `.type` under its own `Alerts` group alongside the `.metadata` group
- **WHEN** the user searches for `.type`
- **THEN** Hidden opens and expands `Alerts` to show `.type`

### Requirement: Pinned and hidden entries

Pinned entries and groups SHALL appear at the top with full path labels. Hidden entries and groups MUST retain their hierarchy in a collapsed Hidden section at the bottom. Dividers MUST separate these sections. Children move with their group unless placed separately. Placements MUST persist across sources and launches, independent of dashboards. Search MUST include both sections.

#### Scenario: Pin an entry

- **WHEN** the user right-clicks `/Arm/Angle` and chooses Pin
- **THEN** `/Arm/Angle` appears in the Pinned section at the top of the tree
- **AND** it no longer appears under the `Arm` group

#### Scenario: Hide a group

- **WHEN** the user right-clicks the `SystemStats` group and chooses Hide
- **THEN** `/SystemStats` and everything in it moves to the collapsed Hidden section at the bottom of the entry browser

#### Scenario: Remember across logs

- **GIVEN** `/Arm/Angle` is pinned
- **WHEN** the user opens another log with `/Arm/Angle`
- **THEN** `/Arm/Angle` is in the Pinned section

### Requirement: Computed section

The entry browser SHALL have a collapsible Computed section at its bottom, above the Hidden section, for the computed entries the shown dashboard defines, see the computed-entries spec. It MUST show how many there are and have a button to add one. Its entries MUST also be listed in the tree, and be draggable onto widgets like the tree's rows. When open without entries, it MUST keep some space and say how to add one, and double-clicking its empty space MUST add one.

#### Scenario: Add a computed entry

- **WHEN** the user presses the add button in the Computed section
- **THEN** the editor opens for a new computed entry, and the section opens to list it once it's saved

#### Scenario: Edit or delete from the menu

- **WHEN** the user right-clicks `/Drive/Speed` in the Computed section, or opens its actions button
- **THEN** the menu has the entry's actions from the tree, with "Edit computed entry" and "Delete computed entry"

#### Scenario: Drag onto a widget

- **WHEN** the user drags `/Drive/Speed` from the Computed section onto a graph
- **THEN** the graph shows `/Drive/Speed`

#### Scenario: Double-click to add

- **GIVEN** the open Computed section has no entries
- **WHEN** the user double-clicks its empty space
- **THEN** an editor for a new computed entry opens

### Requirement: Drag to pin and hide

Users SHALL be able to drag entries and groups between the Pinned section, the Hidden section, and the rest of the tree to pin, hide, or restore them. Empty sections MUST NOT be shown, except while a row is being dragged so it can be dropped there.

#### Scenario: Unhide by dragging

- **GIVEN** `/SystemStats` is hidden
- **WHEN** the user drags it from the Hidden section onto a row outside the Pinned and Hidden sections
- **THEN** `/SystemStats` is shown in the tree again

#### Scenario: Pin by dragging

- **GIVEN** nothing is pinned
- **WHEN** the user starts dragging `/Arm/Angle`
- **THEN** an empty Pinned section appears at the top of the tree
- **WHEN** the user drops it on the Pinned section
- **THEN** `/Arm/Angle` is pinned

#### Scenario: Empty sections

- **GIVEN** nothing is pinned or hidden
- **THEN** neither the Pinned nor the Hidden section is shown

### Requirement: Entry context menu

Right-clicking an entry SHALL open a context menu with Add to dashboard, Copy name, Copy value, Export original log for entries with a log embedded in them, and actions to pin or unpin and hide or unhide it. Right-clicking a group SHALL open a context menu with the pin and hide actions.

The row's menu SHALL show `P` beside Pin or Unpin and `H` beside Hide or Unhide, except in the phone layout. Pressing either key MUST select its action only while the row's menu is open.

#### Scenario: Pin from the row's actions

- **GIVEN** the user opened the `…` menu for `/Arm/Angle`
- **WHEN** the user presses `P`
- **THEN** the menu closes and `/Arm/Angle` moves to the Pinned section
- **WHEN** the user opens that row's actions again and presses `P`
- **THEN** `/Arm/Angle` returns to its group

#### Scenario: Copy name

- **WHEN** the user right-clicks `/Arm/Angle` and chooses Copy name
- **THEN** `/Arm/Angle` is copied to the clipboard

#### Scenario: Copy value

- **WHEN** the user right-clicks an entry and chooses Copy value
- **THEN** its value at the cursor is copied to the clipboard as JSON, except plain strings which are copied without quotes

#### Scenario: Add to dashboard

- **WHEN** the user right-clicks a bindable entry and chooses Add to dashboard
- **THEN** it is added the same way as double-clicking it

### Requirement: Extension commands in the entry menu

On web and desktop, an entry's menu SHALL offer the extension commands that handle an intent for it, see the extensions spec. **Visualize** SHALL replace **Add to dashboard**, and run on a double-click, when only an extension command can show the entry. **Export** SHALL appear when only an extension command can export it. **Open with…** SHALL list the remaining commands with their extension's name.

#### Scenario: Visualize an unsupported entry

- **GIVEN** Studio has no widget for `/Vision/Raw`, and commands from two extensions can visualize it
- **WHEN** the user right-clicks it and chooses Visualize
- **THEN** the command palette asks which command to use and shows each one's extension
- **WHEN** the user chooses one
- **THEN** the palette closes and that command runs for `/Vision/Raw`

#### Scenario: Open a supported entry with an extension

- **GIVEN** an extension command can visualize number entries
- **WHEN** the user right-clicks `/Arm/Angle`
- **THEN** Add to dashboard still adds it to Studio's own widget
- **AND** Open with… lists the extension's command, unless the menu already lists it for its `entry` context

#### Scenario: A command fails

- **WHEN** a command chosen from the menu fails
- **THEN** a toast shows why

### Requirement: Add an entry to a specific widget

The entry row's menu SHALL offer **Add to widget…** alongside **Add to dashboard**. The submenu SHALL list existing widgets on the current dashboard that can bind the entry, distinguishing widgets with the same title, and MUST be omitted when none qualify. Selecting a widget MUST bind the entry there as if dropped on the widget, without creating a pane or changing other widgets.

#### Scenario: Choose a destination for an entry

- **GIVEN** the dashboard has a graph, a table, and a video widget
- **WHEN** the user opens **Add to widget…** for the numeric entry `/Arm/Angle`
- **THEN** the graph and table are listed, but the video widget is not
- **WHEN** the user selects the table
- **THEN** `/Arm/Angle` is added to the table without changing the graph

### Requirement: Entry row actions button

The row's `…` button SHALL open the same actions as the context menu. On devices that support hover, it SHALL show while the row is hovered, focused, or its menu is open. On devices without hover, it SHALL always show. Only the button of the row focused last SHALL be a tab stop, so the tree adds one tab stop at most.

The row's name and value SHALL use the button's space while it is hidden. When the button is visible, it MUST NOT cover the name or value.

#### Scenario: Open actions while editing

- **GIVEN** the entry browser is editing a widget's entries
- **WHEN** the user clicks the `…` button on an unchecked entry or collapsed group
- **THEN** the row's actions open without changing its checked or expanded state

#### Scenario: Open actions with the keyboard

- **GIVEN** a row in the tree is focused
- **WHEN** the user presses Tab
- **THEN** that row's `…` button is focused
- **WHEN** the user presses Tab again
- **THEN** focus leaves the tree

### Requirement: Edit device name from a recording

Where the Robot editor is available, a HOOT device group or signal SHALL offer Edit device name… in both menus. Focus the device's name in Devices for the sole robot or unique best match to that recording. Ask which robot to edit for ties or no match. With no robots, offer adding a local project or creating a Cloud robot and continue to the device.

#### Scenario: Edit a renamed signal's device

- **WHEN** the user chooses Edit device name… on a signal under a grouped device name
- **THEN** the editor focuses the original hardware's name cell

### Requirement: Show in entry browser

On any dashboard with an entry browser, users SHALL be able to reveal an available entry from a widget legend or the widget's active entries. Studio SHALL clear the search, show the entry alongside its neighbors, and briefly highlight it without changing the widget's entries or the entry's placement.

#### Scenario: Locate an entry on a locked or read-only dashboard

- **GIVEN** a graph on a locked or read-only dashboard shows an available Angle entry
- **WHEN** the user chooses Show in entry browser from the legend for Angle
- **THEN** the entry browser opens and highlights Angle without enabling edits

#### Scenario: Find a related entry

- **GIVEN** a graph shows `/Arm/Angle` and the Arm group is collapsed
- **WHEN** the user chooses Show in entry browser for Angle
- **THEN** the entry browser edits that graph and scrolls to Angle in the expanded Arm group
- **AND** the user can select Velocity to add it to the same graph

### Requirement: Native mobile entry checklist

Both apps SHALL keep one searchable checklist open during edits, showing the target, scrubber and timestamp. Each tap MUST apply immediately as one undoable change. Only entries in the target pane SHALL be checked. The ellipsis and long press MUST offer the same contextual actions, including adding to a new dashboard or a chosen widget, copy, pin, hide and metadata when available. Type and sample count SHALL be available without a separate details screen.

#### Scenario: Select several signals

- **WHEN** a user taps an unchecked entry
- **THEN** Studio adds it to the target without modifying another existing pane or opening a temporary preview
- **AND** if there is no dashboard, Studio creates one, filling an empty pane with the suggested widget
- **AND** if the target is full or incompatible, Studio creates and selects a compatible pane and identifies the change
- **WHEN** a user unchecks the last signal
- **THEN** the target widget remains empty and other panes keep their bindings
- **WHEN** a user unchecks an entry bound more than once
- **THEN** every binding of it in the target is removed

#### Scenario: Add a group

- **GIVEN** a graph is the target and the `Arm` group has numeric entries
- **WHEN** the user chooses Add all entries from the group's menu
- **THEN** every compatible entry in the group is added as one undoable change
- **AND** the menu then offers Remove all entries

#### Scenario: Tune a folder

- **GIVEN** a connected robot has tunables under `/Tunable/Arm`
- **WHEN** the user chooses Tune folder from that group's menu
- **THEN** a tuning pane shows the folder's tunables

#### Scenario: Entry missing from a source

- **GIVEN** two logs are visible and only one has `/Vision/Pose`
- **THEN** the entry's row names the log that has it

#### Scenario: Inspect a locked dashboard

- **WHEN** the dashboard is locked
- **THEN** the browser allows inspection and offers unlocking or adding to a new dashboard without editing the locked layout
