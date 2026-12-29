# widgets Specification

## Purpose

Define the behavior shared by every widget: binding entries by name, filtering by accepted data type, following the time cursor, showing several sources at once, and handling missing data, so new widgets are cheap to add. Widgets that don't show entries, such as the notepad, accept no data types and are exempt from the entry binding requirements.

## Requirements

### Requirement: Read-only widgets

Widgets SHALL only display data and MUST NOT write to or modify any data source. The only exception is the Tuning widget, which changes the robot's tunable values (see the tuning spec).

#### Scenario: No editing

- **GIVEN** a widget bound to a live NT entry
- **THEN** the widget offers no way to change the entry's value

### Requirement: Accepted data types

Each widget type SHALL declare the data types it accepts, which MAY be specific struct types such as `SwerveModuleState[]`, and only entries of accepted types MUST be bindable to it.

#### Scenario: Type mismatch on drop

- **GIVEN** a widget that only accepts strings
- **WHEN** the user drags a numeric entry onto it
- **THEN** the entry is not bound
- **AND** the user is shown that the type is not accepted

### Requirement: Entry limit

The tuning pane MUST accept any number of tunables. For all other widgets, Studio MUST limit new additions to a total of 30 bindings per widget, or one for Value. Hidden entries, missing entries, and repeated bindings all count. A group that doesn't fit MUST be rejected as a whole, and the user MUST be told why. Existing widgets above the limit MUST keep their bindings and still allow editing, reordering, and removal.

#### Scenario: Move to a full widget

- **GIVEN** a graph with 30 bindings
- **WHEN** the user drags a compatible entry from another widget onto it
- **THEN** the entry stays in the original widget
- **AND** the target widget shows why it can't accept the entry

### Requirement: Edit entries button

Each widget that accepts entries SHALL have an Edit entries button in its pane header that starts editing its entries in the entry browser, or stops it if it's already being edited. The button MUST show as pressed while its widget is being edited.

The shared "No entries" state SHALL have an Add entries button that opens the entry browser to edit that widget's entries. The button MUST show the Edit entries shortcut except in the phone layout.

#### Scenario: Start editing

- **GIVEN** a console widget
- **WHEN** the user presses its Edit entries button
- **THEN** the entry browser edits the console's entries

#### Scenario: Add entries to an empty widget

- **GIVEN** a table with no bound entries and a collapsed entry browser
- **WHEN** the user presses Add entries in the table's empty state
- **THEN** the entry browser opens to edit the table's entries and focuses its search box

#### Scenario: Set up an empty widget in the native apps

- **GIVEN** a graph with no bound entries in a single pane on iOS or Android
- **THEN** the graph shows the "No entries" state with Add entries, and Widget options is still available
- **WHEN** no log or robot is open
- **THEN** the state offers Open log instead

#### Scenario: Notepad

- **GIVEN** a notepad
- **THEN** its pane header has no Edit entries button

### Requirement: Group widget commands in the pane menu

The pane context menu SHALL put commands for the widget as a whole next to **Change widget**. Commands that depend on the right-clicked binding or scene position MUST stay with the contextual commands.

#### Scenario: Reset a graph from the pane menu

- **GIVEN** a graph showing data
- **WHEN** the user right-clicks it
- **THEN** **Reset view** is directly below **Change widget**, without a separator between them

### Requirement: Remove a legend entry

Hovering a legend entry or focusing its remove button SHALL reveal the button without moving other entries or wrapping the legend. In a horizontal legend the button SHALL appear after the name, covering the end only when space is limited. Vertical rows and rows with pickers, units or notes MUST reserve space for the button clear of other controls. While editing entries, all remove buttons SHALL stay visible. Locked dashboards MUST omit these buttons.

#### Scenario: Remove a field entry

- **GIVEN** a field showing the same pose as a robot and a ghost
- **WHEN** the user clicks the remove button on the ghost row
- **THEN** the robot remains and the ghost disappears

### Requirement: Edit entries from the context menu

A widget's context menu SHALL offer Edit entries and to remove a bound entry. Right-clicking the part of a widget that shows an entry, such as a table column header, MUST offer to remove that entry directly; elsewhere, bound entries MUST be listed as checkboxes in an "Entries" submenu, with their role when it's shown in the legend. Middle-clicking the part of a widget that shows an entry SHALL remove it, and only that binding of an entry bound more than once.

#### Scenario: Remove a table column

- **GIVEN** a table showing `/Arm/Angle`
- **WHEN** the user right-clicks the `/Arm/Angle` column header and chooses "Remove /Arm/Angle"
- **THEN** the table stops showing `/Arm/Angle`

#### Scenario: Middle-click to remove

- **GIVEN** a table showing `/Arm/Angle`
- **WHEN** the user middle-clicks the `/Arm/Angle` column header
- **THEN** the table stops showing `/Arm/Angle`

#### Scenario: Remove one of two bindings

- **GIVEN** a field widget showing `/Drive/Pose` as a robot and as a ghost
- **WHEN** the user opens the context menu outside the drawings and unchecks "Entries", then "/Drive/Pose (Ghost robot)"
- **THEN** the widget only shows `/Drive/Pose` as a robot

#### Scenario: Edit one binding in the native apps

- **GIVEN** a field in the iOS or Android app showing `/Drive/Pose` as a robot and as a ghost
- **WHEN** the user long-presses the ghost's legend entry
- **THEN** the menu offers the same role, color, source, connect, move, and remove items as the web app
- **WHEN** the user removes it
- **THEN** the robot remains with its options unchanged

### Requirement: Toggle several entries in one menu

On the web, the context menu's "Entries" submenu SHALL stay open while entries are toggled. Entries unchecked since the menu opened MUST stay listed, and checking one again MUST restore it in its original position.

#### Scenario: Restore an entry before closing the menu

- **GIVEN** a graph showing `/Arm/Angle` then `/Arm/Voltage`
- **WHEN** the user unchecks `/Arm/Angle` in the "Entries" submenu, then checks it again without closing the menu
- **THEN** the chart shows `/Arm/Angle` then `/Arm/Voltage`

### Requirement: Bind by drag and drop

Users SHALL be able to bind an entry by dragging it from the entry browser onto a widget.

#### Scenario: Drag from entry browser

- **WHEN** the user drags an accepted entry from the entry browser onto a widget
- **THEN** the entry is bound to that widget

#### Scenario: Bind again

- **GIVEN** a widget showing `/Arm/Angle`
- **WHEN** the user drags `/Arm/Angle` onto it from the entry browser or another widget
- **THEN** the widget shows `/Arm/Angle` twice

### Requirement: Drop entries on empty panes

Dropping an entry on an empty pane SHALL show the entry's default widget there, the same one double-clicking it adds. A group MUST use the default widget of most of its entries, the first entry's on ties, and bind the entries under it that widget can show. While dragged over an empty pane, the pane MUST say which widget it will show. An entry dragged out of a widget MUST be moved out of it, like dropping it on another widget.

#### Scenario: Drop on an empty pane

- **GIVEN** an empty pane
- **WHEN** the user drags a `struct:Pose2d` entry onto it
- **THEN** the pane shows a field widget bound to the entry

#### Scenario: Drop a group on an empty pane

- **GIVEN** an empty pane and an `Arm` group with a `string[]` entry, a `double` entry, and a `boolean` entry
- **WHEN** the user drags `Arm` onto the pane
- **THEN** the pane shows a graph bound to the `double` and `boolean` entries

### Requirement: Drag entries out of widgets

The part of a widget that shows an entry, such as a table column header or swerve legend item, SHALL be draggable. Dropping it on another entry of the same widget MUST move it to that entry's position, and dropping it on another widget MUST move it after that widget's entries. Rows whose other parts have their own interactions, such as selecting values, MUST be dragged by the entry name. Widgets that don't show entries individually, such as the console, are exempt.

#### Scenario: Reorder

- **GIVEN** a table showing `/Arm/Angle` then `/Arm/Voltage`
- **WHEN** the user drags the `/Arm/Voltage` column header onto the `/Arm/Angle` column header
- **THEN** the table shows `/Arm/Voltage` then `/Arm/Angle`
- **AND** while dragging, a line marks where it will go

#### Scenario: Move to another widget

- **GIVEN** a table and a graph showing `/Intake/HasPiece`
- **WHEN** the user drags the `/Intake/HasPiece` timeline row onto the table
- **THEN** the table shows `/Intake/HasPiece` and the graph doesn't

#### Scenario: Dropped outside a widget

- **WHEN** the user drags a table column header and drops it outside any widget
- **THEN** the table is unchanged

### Requirement: Move a binding from its context menu

A binding's context menu SHALL offer **Move to…** with other widgets on the current dashboard that can bind the entry. It MUST omit the submenu when no destination qualifies and distinguish widgets with the same title. Picking a destination MUST append the binding there and remove it from the original widget, with the same effect as dropping it on the destination widget. Dragging MUST still work.

#### Scenario: Move a binding without dragging

- **GIVEN** a graph shows `/Intake/HasPiece` and the dashboard has a table and a video widget
- **WHEN** the user opens **Move to…** from the graph binding's context menu
- **THEN** the menu lists the table, but not the graph or the video widget
- **WHEN** the user selects the table
- **THEN** the binding is appended to the table and removed from the graph

### Requirement: Roles

A widget MAY show entries in different ways, called roles, such as the field drawing a `Pose2d` as a robot or a ghost. Each binding's role SHALL be inferred unless the user picks one, and unless the widget infers it from the bindings before it, a binding of an entry that's bound more than once MUST infer the first role none of the entry's other bindings have. A picked role the entry can't take, such as after opening a log where its type is different, MUST be kept but not used.

#### Scenario: Second binding

- **GIVEN** a field widget showing `/Drive/Pose` as a robot
- **WHEN** the user drags `/Drive/Pose` onto it again
- **THEN** the new binding is drawn as a ghost

#### Scenario: Picked role doesn't fit

- **GIVEN** a field widget showing `/Drive/Pose` as a ghost
- **WHEN** the user opens a log where `/Drive/Pose` is a `Translation2d`
- **THEN** it is drawn as a point
- **AND** it is drawn as a ghost again once a log where it's a `Pose2d` is opened

### Requirement: Connections

A widget MAY let bindings be connected to each other, such as the field drawing lines from a robot to the tags it sees. Connections MUST be saved with the dashboard, and MUST be removed when either binding is removed or moved to another widget.

#### Scenario: Source removed

- **GIVEN** a field widget where `/Drive/Pose` is connected to `/Vision/SeenTags`
- **WHEN** the user removes `/Drive/Pose`
- **THEN** `/Vision/SeenTags` isn't connected to anything

### Requirement: Pick a role

The legend SHALL show a binding's role after its name when the entry can take more than one role, is bound more than once, or [can be a ghost](../widget-field/spec.md#requirement-ghosts-on-the-field), and clicking the role MUST open a dropdown listing the entry's roles. Right-clicking the entry MUST also list its roles to pick from, including in widgets that don't show roles, such as the graph.

#### Scenario: Pick a role

- **GIVEN** a field widget showing `/Drive/Pose` as a robot
- **WHEN** the user clicks "Robot" in its legend item and chooses "Point"
- **THEN** `/Drive/Pose` is drawn as a point

#### Scenario: One role

- **GIVEN** a swerve widget showing `/Drive/MeasuredStates`, a `SwerveModuleState[]` entry, once
- **THEN** its legend item doesn't show a role

### Requirement: Remember bound entry types

When no source is visible, Studio SHALL use the last type it saw for each bound entry on this device to offer role choices. A binding pinned to a source MUST use only the type seen for that source. Remembered types MUST NOT supply values.

#### Scenario: Change a robot model after closing a log

- **GIVEN** a 3D field shows a robot from a pose entry
- **WHEN** the user closes the only log
- **THEN** the user can still pick a robot model in the legend
- **AND** the field shows no pose until a source provides one

### Requirement: Stable role width

A role in the legend MUST take up the width of the entry's widest role, so picking another doesn't resize the legend or move what's beside it.

#### Scenario: Pick a shorter role

- **GIVEN** a field widget showing `/Drive/Pose` as a robot in 2D
- **WHEN** the user picks "Fuel" as its role
- **THEN** the legend keeps its width

### Requirement: Hide entries

Clicking a binding's swatch in a widget's legend SHALL hide it, and clicking it again MUST show it. Hidden bindings MUST stay in the legend with a hollow swatch and a muted name, and MUST NOT be drawn or used, such as for the swerve widget's heading. Hiding a binding MUST NOT change the other bindings' colors or roles. Widgets without a legend SHALL show every binding.

#### Scenario: Hide a robot

- **GIVEN** a field widget showing `/Drive/Pose` and `/Vision/EstimatedPose`
- **WHEN** the user clicks the swatch next to `/Vision/EstimatedPose`
- **THEN** `/Vision/EstimatedPose` isn't drawn
- **AND** its legend item has a hollow swatch
- **AND** `/Drive/Pose` keeps its color

### Requirement: Widget options

A widget MAY declare a few options to override what it infers from its entries or pick what can't be inferred. Options MUST be listed in a Widget options popover, whose pane header button only widgets with options have, and MUST be saved with the dashboard. A widget MAY also show controls for its options inside the widget, which change the same saved value. Changing the widget type MUST reset its options.

#### Scenario: Pick an option

- **GIVEN** a field widget
- **WHEN** the user opens its options and picks "Red left" for Orientation
- **THEN** the field is drawn with the red alliance on the left
- **AND** the choice is kept when the dashboard is reopened

#### Scenario: Choices from the user's files

- **GIVEN** the user added a robot project
- **WHEN** the user opens a robot widget's options
- **THEN** the Robot option lists the project's robot

#### Scenario: Invalid saved option

- **GIVEN** a dashboard saved with an option value the widget no longer supports
- **THEN** the widget uses the option's inferred choice or its default

### Requirement: Auto options

An option the widget can infer SHALL offer an "Auto" choice, labeled with the inferred choice, which is used until another choice is picked.

#### Scenario: Auto

- **GIVEN** a widget with an option it infers from its entries
- **WHEN** the user opens its options
- **THEN** the option shows "Auto" with the choice it inferred, ex. "Auto (PS4)"
- **AND** picking "Auto" after picking another choice goes back to the inferred one

### Requirement: Pick entry colors

Bindings SHALL be colored automatically by default. Right-clicking a binding's swatch in a widget's legend MUST open a picker with "Auto" and the chart colors, and MUST show the binding's current choice. Picking a color MUST draw the binding in it and save it with the dashboard, and picking "Auto" MUST go back to the automatic color. Picking a binding's color MUST NOT change the other bindings' colors.

#### Scenario: Recolor a robot

- **GIVEN** a field widget showing `/Drive/Pose` and `/Vision/EstimatedPose`
- **WHEN** the user right-clicks the swatch next to `/Vision/EstimatedPose` and picks a green color
- **THEN** `/Vision/EstimatedPose` and its swatch are green
- **AND** `/Drive/Pose` keeps its color

### Requirement: Pick a color from the binding context menu

A binding with a color picker on its swatch SHALL also offer a **Color** submenu in its context menu. The submenu MUST offer the same **Auto** and chart color choices and indicate the current selection. Picking a color through either route MUST update the same saved setting without changing the binding's visibility. Bindings without a color picker MUST NOT show this submenu.

#### Scenario: Restore the automatic color from the row

- **GIVEN** a binding whose color was set from its swatch picker
- **WHEN** the user right-clicks its legend name and chooses **Color** > **Auto**
- **THEN** the binding returns to its automatic color
- **AND** the swatch picker also shows **Auto** selected

### Requirement: Follow the cursor

Value-style widgets SHALL show the latest value at or before the global time cursor, and time-series widgets MUST mark the cursor position. The Histogram widget uses a time range instead of the cursor (see widget-histogram). The Camera widget shows only live frames while the timeline is following live data (see widget-camera). While a log plays, the field and swerve widgets move poses between samples instead (see their smooth playback requirements).

#### Scenario: Latest value at cursor

- **GIVEN** an entry was set to 3 at 10 s and 5 at 20 s
- **WHEN** the cursor is at 15 s
- **THEN** a value-style widget shows 3

### Requirement: Missing data

When a bound entry doesn't exist in a visible source, even under its other NetworkTables name (see the data-sources spec), the widget MUST draw nothing for it from that source and keep drawing it from the others. When the entry is missing from every visible source, or no source is visible, the widget SHALL show its own view without data, saying "No data" and why, instead of an error. The binding MUST be kept either way.

#### Scenario: Entry missing from source

- **GIVEN** a widget bound to `/Arm/Angle`
- **WHEN** the user opens a log without `/Arm/Angle`
- **THEN** the widget shows "no data" for that entry
- **AND** the binding is kept for future sources

#### Scenario: Entry missing from one of two sources

- **GIVEN** a graph bound to `/Arm/Angle`, and `qual12.wpilog` and `qual13.wpilog` are open
- **AND** only `qual12.wpilog` has `/Arm/Angle`
- **THEN** the graph draws `/Arm/Angle` from `qual12.wpilog` without a "no data" state

### Requirement: Ready for data

A widget with bound entries SHALL draw its own view without data, such as a graph's empty plot, rather than a shared placeholder that replaces the widget, so the frame its first data arrives in doesn't also build the widget.

#### Scenario: Open a log for a graph without data

- **GIVEN** a graph bound to `/Arm/Angle` before a log is open
- **THEN** it shows its empty plot with "No data"
- **WHEN** the user opens a log with `/Arm/Angle`
- **THEN** the same graph draws `/Arm/Angle` and "No data" goes away

### Requirement: Several sources

Widgets SHALL draw each bound entry from every visible source that has it, at the same moment of each source after they're lined up (see the data-sources spec's line up sources). An entry MUST keep its color in every source, and each source SHALL have its own line style in source list order: solid for the time base, then dashed, dotted, and dash-dot, repeating after that.

#### Scenario: Compare two matches

- **GIVEN** a graph bound to `/Drive/Velocity` in red
- **AND** `qual12.wpilog` and `qual13.wpilog` are open, with `qual12.wpilog` on top
- **THEN** the graph draws `/Drive/Velocity` from `qual12.wpilog` as a solid red line and from `qual13.wpilog` as a dashed red line

### Requirement: Source labels

Legends MUST label each source's line with the source's short name, ex. `Q12` or `Live`, and MUST NOT label sources while only one is visible. With one visible source, widgets MUST look the same as before several sources existed.

#### Scenario: Label two matches

- **GIVEN** a graph bound to `/Drive/Velocity`, with `qual12.wpilog` and `qual13.wpilog` visible
- **THEN** the legend labels its lines `Q12` and `Q13`

#### Scenario: One source

- **GIVEN** only `qual12.wpilog` is visible
- **THEN** widgets draw it with solid lines and without source labels

### Requirement: Pin a binding to a source

A binding's context menu SHALL offer a Source submenu with All sources, the default, and each open source. Pinning a binding to a source MUST draw it only from that source, whether or not that source is the time base, and the binding MUST keep its pin when sources are reordered. Pins SHALL be saved with the dashboard by the source's name, and a widget whose bindings are all pinned to a source that isn't open MUST say "No data" and name that source.

#### Scenario: Pin to the live session

- **GIVEN** a graph bound to `/Drive/Velocity`, while connected to the robot with `reference.wpilog` open
- **WHEN** the user pins the binding to the live session
- **THEN** the graph only draws `/Drive/Velocity` from the live session

#### Scenario: Pinned source closed

- **GIVEN** a binding pinned to `qual12.wpilog`
- **WHEN** the user closes `qual12.wpilog`
- **THEN** the binding shows "no data" for `qual12.wpilog`
- **AND** the binding keeps its pin

### Requirement: Widget errors

When a widget fails to draw, its pane SHALL show the error with a button to try again, and the rest of the app MUST keep working. The widget MUST try again when its entries or options change.

#### Scenario: Widget crashes

- **GIVEN** a dashboard with a field widget and a graph
- **WHEN** the field widget fails to draw
- **THEN** its pane shows the error with "Try again"
- **AND** the graph keeps working

### Requirement: Shortened entry names

Widgets SHALL shorten the `/Telemetry`, `/NT:/Telemetry`, `/Robot`, `/RealOutputs`, `/AdvantageKit`, `/AdvantageKit/RealOutputs`, and `/AdvantageKit/DriverStation` prefixes of entry names to their slashes and capital letters, preserving the colon in `/NT:`. Widgets MUST show the shortened prefixes dimmed and show the whole name in full when the shortened prefix has been hovered for a short delay. `/ReplayOutputs` MUST NOT be shortened, so replayed outputs stand out from real ones.

#### Scenario: Shortened name

- **GIVEN** a widget bound to `/Robot/Arm/Angle`
- **THEN** the widget shows `/R/Arm/Angle` with `/R` dimmed

#### Scenario: Shortened telemetry names

- **GIVEN** a widget bound to `/Telemetry/Arm/Angle` and `/NT:/Telemetry/Drive/Speed`
- **THEN** the widget shows `/T/Arm/Angle` and `/NT:/T/Drive/Speed` with their shortened prefixes dimmed

#### Scenario: Shortened AdvantageKit name

- **GIVEN** a widget bound to `/AdvantageKit/RealOutputs/Arm/Angle`
- **THEN** the widget shows `/AK/RO/Arm/Angle` with `/AK/RO` dimmed

#### Scenario: Hover to expand

- **WHEN** the user hovers `/R` in `/R/Arm/Angle`
- **THEN** after a short delay it grows to show `/Robot/Arm/Angle`

#### Scenario: Hovering the rest of the name

- **WHEN** the user hovers `/Arm/Angle` in `/R/Arm/Angle`
- **THEN** the prefix stays shortened

### Requirement: Long names in legends

When a legend has no room for an entry's full name, it SHALL shorten the segments before the fewest last segments that tell it apart from the widget's other entries, one at a time from the first and only as many as it needs to fit, the same way as shortened prefixes, without dimming their letters. A segment that would shorten the same as another entry's segment under the same parent MUST stay in full. The name SHALL go back to its full form once there's room for it.

#### Scenario: Shortened segment

- **GIVEN** a narrow field legend bound to `/Robot/Localization/EstimatedPose`
- **THEN** the legend shows `/R/L/EstimatedPose` with `/R` and the slashes dimmed, but not `L`

#### Scenario: Collapsed hyphenated segment

- **GIVEN** a narrow legend bound to `/Robot/front-left/EstimatedPose`
- **THEN** the legend keeps each hyphen and the first letter after it, showing `/R/f-l/EstimatedPose`

#### Scenario: Names that differ near the end

- **GIVEN** a narrow field legend bound to `/Robot/Drive/Modules/FrontLeft/State` and `/Robot/Drive/Modules/FrontRight/State`
- **THEN** the legend shows `/R/D/M/FrontLeft/State` and `/R/D/M/FrontRight/State`

#### Scenario: Only as short as needed

- **GIVEN** a legend a little too narrow for `/Robot/Drive/Modules/FrontLeft/State` beside `/Robot/Drive/Modules/FrontRight/State`
- **THEN** the legend shows `/R/D/Modules/FrontLeft/State`

### Requirement: Hovering long names in legends

Hovering a shortened segment in a legend MUST only show that segment in full. Legend names that still don't fit once shortened MUST be cut off, and MUST scroll to show the rest while hovered.

#### Scenario: Scroll the rest of the name

- **GIVEN** a legend too narrow for `/R/L/EstimatedPose`
- **WHEN** the user hovers the name
- **THEN** it scrolls back and forth to show the rest of the name

### Requirement: Legend names beside notes

A legend row's name SHALL give up its room before the row's notes and robot picker, but only down to its shortest form or half the row, after which they MUST be cut off along with it, and notes MUST also scroll to show the rest while hovered.

#### Scenario: Name beside a note

- **GIVEN** a 3D field legend a little too narrow for `/Robot/Arm/Mechanism` and its note "Connect to a robot"
- **THEN** the legend shortens the name and shows the note in full
- **WHEN** the legend is much narrower
- **THEN** the legend shows the start of the name and the start of the note, each cut off

### Requirement: Collapsible legends

All widget legends, including Histogram summaries and extension legends, SHALL collapse when their rows take more than 30% of the widget height. The entry count button MUST support preview and pinning as described in widget-graph. A legend with at least three entries MUST also offer a collapse button when the rows fit. A manually collapsed legend MUST stay collapsed across resizes until the user expands it or fewer than three entries remain.

#### Scenario: Reopen a shared dashboard

- **GIVEN** a user manually collapses one of two legends on a shared dashboard
- **WHEN** they restart Studio and reopen the dashboard on that device
- **THEN** only that legend remembers the collapse
- **AND** other teammates' legends stay unchanged
- **WHEN** the user expands the legend and reopens the dashboard
- **THEN** it follows the automatic height rule again

#### Scenario: Collapse a field legend

- **GIVEN** three entries fit in a Field legend
- **WHEN** the user collapses the legend and enlarges the widget
- **THEN** the legend still shows "3 entries"
- **WHEN** the user clicks that button
- **THEN** all three rows appear again

### Requirement: Scrollable legends

Overflowing legends MUST support keyboard scrolling and leave swatch buttons fully visible. They SHALL use the same scroll fade as the sidebar (see app-shell), leaving the background and native scrollbar intact. Wide histogram summaries MUST scroll horizontally.

#### Scenario: Scroll through a long legend

- **GIVEN** a legend with more rows than fit, scrolled to the top
- **THEN** only its bottom edge fades
- **WHEN** the user scrolls partway through it
- **THEN** both edges fade
- **WHEN** the user reaches the last row
- **THEN** only its top edge fades

### Requirement: Dimmed slashes in entry names

Widgets and the entry browser SHALL show the slashes in full entry names dimmed, so the name's segments stand out.

#### Scenario: Dimmed slashes

- **GIVEN** a widget bound to `/Drive/Module/Angle`
- **THEN** the widget shows `Drive`, `Module`, and `Angle` with the slashes between them dimmed

### Requirement: Default widget for an entry

Direct live tunables SHALL default to Tuning. Driver Station controllers use Controller, `/console`, `/messages`, and `/RealOutputs/Console` use Console, Driver Station display strings use Value, and other numbers, strings and booleans use Graph. `SwerveModuleState[]`, `SwerveModuleVelocity[]` and `SwerveModulePosition[]` use Swerve, `Color` and `Color8Bit` scalars and arrays use LEDs, and `Mechanism2d` uses Robot. Remaining entries use Field if it accepts them, otherwise Table.

#### Scenario: Numeric entry

- **WHEN** a `double` entry is added by double-clicking it
- **THEN** it is shown in a graph

#### Scenario: Console entry

- **WHEN** the user double-clicks `/messages`, `/PyKit/RealOutputs/Console`, or `/NT:/AdvantageKit/RealOutputs/Console`
- **THEN** it is shown in a console

#### Scenario: Boolean entry

- **WHEN** a boolean entry is added by double-clicking it
- **THEN** it is shown in a graph

#### Scenario: Swerve module states

- **WHEN** a `SwerveModuleState[]` entry is added by double-clicking it
- **THEN** it is shown in a swerve widget

#### Scenario: Controller entry

- **WHEN** `/DS:joystick1/buttons` is added by double-clicking it
- **THEN** it is shown in a controller widget showing controller 1

#### Scenario: Pose entry

- **WHEN** a `struct:Pose2d` entry is added by double-clicking it
- **THEN** it is shown in a field widget

#### Scenario: Mechanism entry

- **WHEN** a `Mechanism2d` entry is added by double-clicking it
- **THEN** it is shown in a robot widget

#### Scenario: Struct entry

- **WHEN** a `struct:ChassisSpeeds` entry is added by double-clicking it
- **THEN** it is shown in a table
