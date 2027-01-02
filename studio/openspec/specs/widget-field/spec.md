# widget-field Specification

## Purpose

Define the field widget, which draws robots and other field-relative poses on the FRC field of the log's season, in a top-down 2D view or a 3D view, so teams can see where the robot was and where it was trying to go. 3D adds what 2D can't show: robot height and tilt, game pieces and vision poses above the floor, and the robot's CAD and mechanisms on the field. The widget works without any settings: each entry's role is inferred, and MAY be changed from the legend.

## Requirements

### Requirement: Field inputs

The field widget SHALL accept `Pose2d`, `Pose3d`, `Translation2d`, `Translation3d`, `Rectangle2d`, and `Ellipse2d` entries and arrays of them, `Mechanism2d` entries, and number and `Rotation2d` entries in [part axis roles](../widget-robot/spec.md#requirement-part-axis-roles), and any number of them MAY be bound.

The field MUST only accept a number or `Rotation2d` when a robot bound to this field has a part that the entry can move.

#### Scenario: No robot on the field

- **GIVEN** a robot project with an arm that turns is available on the device
- **WHEN** the user drops a number on a field with no robot
- **THEN** the field rejects the drop

#### Scenario: Several entries

- **WHEN** the user binds `/Drive/Pose`, a `Pose2d` entry, and `/Auto/ShootingZone`, a `Rectangle2d` entry
- **THEN** both are drawn on the field

### Requirement: Field roles

The field widget SHALL offer these roles, the inferred one first: single poses are a robot, ghost, or point; pose arrays are points or a path; single translations are a point; translation arrays are a path or points; and rectangles and ellipses are shapes. The first single pose in the legend MUST infer a robot and later ones a ghost, and pose arrays MUST infer a path instead when the last part of their name contains "path" or "trajectory" (ignoring case).

#### Scenario: Robot pose

- **WHEN** the user binds `/Drive/Pose`, a `Pose2d` entry
- **THEN** it is drawn as a robot

#### Scenario: Trajectory by name

- **WHEN** the user binds `/PathPlanner/ActivePath`, a `Pose2d[]` entry
- **THEN** it is drawn as a path

#### Scenario: Pose array points

- **WHEN** the user binds `/Vision/TagPoses`, a `Pose3d[]` entry
- **THEN** each pose is drawn as a point

#### Scenario: Game piece position

- **WHEN** the user binds `/Vision/NotePosition`, a `Translation3d` entry
- **THEN** it is drawn as a point without a heading line

#### Scenario: Zone

- **WHEN** the user binds `/Auto/ShootingZone`, a `Rectangle2d` entry
- **THEN** it is drawn as a shape

### Requirement: Ghosts on the field

Any binding drawn on the field, except parts and mechanisms, SHALL be able to be a ghost, picked with a "Ghost" checkbox below the roles in both role menus. Ghosts MUST be drawn see-through in the colors they have otherwise, except [3D robots](#requirement-3d-robots), and parts and mechanisms MUST follow the robot they're on. Dashboards saved with the ghost role MUST still show ghost robots.

#### Scenario: Ghost path

- **GIVEN** a field widget showing `/PathPlanner/ActivePath` as a path
- **WHEN** the user clicks "Path" in its legend row and checks "Ghost"
- **THEN** the path is drawn see-through in the same color
- **AND** its legend row says "Ghost path"

### Requirement: Ghosts in role menus

The role menus MUST NOT list ghost robots as a role of their own. Picking another role MUST keep the binding a ghost, and its label MUST say so, ex. "Ghost point".

#### Scenario: Change a ghost's role

- **GIVEN** a field widget showing `/Drive/Setpoint` as a ghost robot
- **WHEN** the user picks "Point" in its legend row
- **THEN** it's drawn as a see-through point

#### Scenario: Robot that isn't a ghost

- **GIVEN** a field widget showing `/Drive/Setpoint` as a ghost robot, inferred since it's the second pose
- **WHEN** the user unchecks "Ghost"
- **THEN** it's drawn as a solid robot

### Requirement: Logged game pieces

For poses and translations (including arrays), both role menus SHALL offer the field season's pieces and the current selection. Both views SHALL draw one piece per position at field scale in its own color, independent of staged pieces. In 3D, 2D positions place pieces on the carpet and 3D positions locate their centers. Poses rotate pieces by yaw in 2D and full rotation in 3D. By default Coral lies along X, Notes lie flat, and Cones stand upright.

#### Scenario: Changing the field season

- **GIVEN** a binding shown as Coral on the 2025 field
- **WHEN** the user switches to the 2026 field
- **THEN** the binding still draws Coral and offers Fuel alongside it
- **AND** after choosing Fuel, the only game piece offered is Fuel

#### Scenario: Tracking fuel in flight

- **GIVEN** a field with staged pieces hidden
- **WHEN** the user chooses Fuel for a `Translation3d[]` entry
- **THEN** the field shows a ball at each logged position, including its height in 3D
- **AND** an empty array clears those balls

#### Scenario: Coral on the carpet

- **WHEN** the user chooses Coral for a `Pose2d` entry
- **THEN** the pipe lies on the carpet along the pose's heading

### Requirement: 3D roles

Single `Pose3d` entries SHALL also offer a Camera role, and [part roles](../widget-robot/spec.md#requirement-part-roles) for the widget's robots' parts. `Pose3d` arrays SHALL offer a parts role, inferred instead of points or a path when the last part of their name contains "component" (ignoring case). Mechanisms SHALL offer the robot widget's plane roles, XZ plane first. Cameras, parts, and mechanisms MUST only be drawn in 3D, and the legend MUST mark them "3D only" in 2D.

#### Scenario: Component poses

- **WHEN** the user binds `/Robot/Components`, a `Pose3d[]` entry
- **THEN** its role is parts

### Requirement: Field view

In 2D, the field widget SHALL draw its [season](#requirement-field-season)'s FRC field as its 3D model from above, at that field's size, fit to the widget. The view MUST fill the pane below its header at any shape, with the pane's corners, so the room around the field can be used when zoomed in. The field MUST show its boundary with the same small margin on every side, cropping the driver station areas. The field SHALL have the same neutral gray background in every theme.

#### Scenario: Tall widget

- **GIVEN** a field widget in a tall, narrow pane
- **WHEN** the user zooms in
- **THEN** the field grows into the space above and below it until it fills the pane

#### Scenario: Zoomed in to the pane's edges

- **GIVEN** a 2D field widget
- **THEN** the unzoomed field keeps a small margin from the pane's edges
- **WHEN** the user zooms in
- **THEN** the field reaches the pane's edges, with its bottom corners rounded like the pane's

#### Scenario: No entries

- **GIVEN** a field widget with no bound entries, or no source
- **THEN** the field is drawn instead of an empty state

### Requirement: Field season

The field widget SHALL have a Season option listing each season's year from 2023 through the current season, the newest one Studio has. It MUST be inferred from the year the source is from: the date of the log's wall clock or file name, or now for a live session. A year newer than the current season, before 2023, or unknown MUST infer the current season. Each season MUST use its own field's size, drawing, and 3D model, of its welded field where there were two.

#### Scenario: Log from a past season

- **GIVEN** a log recorded in March 2024
- **THEN** the Season option is "Auto (2024)"
- **AND** the field is the 2024 field

#### Scenario: Live session

- **WHEN** the user connects to a robot
- **THEN** the Season option is the current season

#### Scenario: Log from before 2023

- **GIVEN** a log recorded in 2022
- **THEN** the Season option is the current season

#### Scenario: Pick a season

- **GIVEN** a field widget showing a log recorded in 2025
- **WHEN** the user picks 2024 for Season
- **THEN** the 2024 field is drawn, at its size, and poses keep their field coordinates

### Requirement: Fields from extensions

On web and desktop, the Season option SHALL list the fields of active extensions after the built-in seasons, by name. They MUST NOT be inferred. Each SHALL be drawn at its size from its top-down image and 3D model, or as an [unavailable field](#requirement-unavailable-field) without them. When reading one fails, the widget MUST say the field couldn't be loaded.

#### Scenario: Pick an older game's field

- **GIVEN** an installed extension with a field named "2019 Deep Space"
- **WHEN** the user picks it for Season
- **THEN** the field is drawn at its size in 2D and 3D, and poses keep their field coordinates

#### Scenario: Field without a model

- **GIVEN** an extension's field with only a size
- **THEN** both views draw its boundary with the widget's drawings on it

### Requirement: Missing season

A picked season that Studio doesn't have SHALL stay picked and listed in the Season option. The widget MUST say the field isn't available instead of drawing another one, and draw it once Studio has it. For an extension's field, it MUST name the extension and field, or on mobile and in embeds, say that it needs Studio on the web or desktop.

#### Scenario: Teammate without the extension

- **GIVEN** a shared dashboard whose field widget uses an extension's 2019 field
- **WHEN** a teammate without the extension opens it
- **THEN** the widget says which extension and field it needs, and the dashboard keeps the 2019 field
- **WHEN** they install the extension
- **THEN** the 2019 field is drawn

#### Scenario: Season from a newer version

- **GIVEN** a dashboard with a season newer than this version of Studio has
- **THEN** the widget says it has no field for that year and to update Studio

### Requirement: Season match timings

Each season SHALL have its match timings: how long auto lasts, the delay before teleop, and how long teleop lasts, including its end game. 2023 through 2025 MUST be 15 s, 3 s, and 135 s, and 2026 MUST be 20 s, 3 s, and 140 s. Practice matches (see the simulator-controls spec's practice timings) and the timeline's active hub shifts MUST use them.

#### Scenario: 2026 practice match

- **GIVEN** the current season is 2026 and the user hasn't changed the practice timings
- **WHEN** the user runs a practice match in the simulator
- **THEN** auto lasts 20 s and teleop 140 s

### Requirement: Past seasons offline

The current season's field SHALL be available offline wherever Studio is. A past season's field SHALL be downloaded the first time a field widget shows it, and MUST then stay available offline on that device until 30 days after a field widget last showed it.

#### Scenario: Review last season's logs at an event

- **GIVEN** the user opened a 2025 log in a field widget a week ago, while online
- **WHEN** they open another 2025 log with no internet connection
- **THEN** the 2025 field is drawn in 2D and 3D

#### Scenario: Unused past season

- **GIVEN** a field widget last showed the 2024 field 31 days ago
- **THEN** the 2024 field isn't kept on the device anymore

### Requirement: Unavailable field

When a season's drawing or 3D model isn't available, ex. a past season offline before it was ever shown, the field widget SHALL draw that season's field boundary at its size on the gray background, flat in 3D, with the widget's drawings on it as usual. When loading failed, it MUST say the season's field isn't available offline, and it MUST draw the field once it can load it.

#### Scenario: Offline without a past season

- **GIVEN** the device is offline and has never shown the 2023 field
- **WHEN** the user opens a 2023 log in a field widget
- **THEN** robots are drawn on the 2023 field's boundary
- **AND** the widget says the 2023 field isn't available offline
- **WHEN** the device goes back online
- **THEN** the 2023 field is drawn

### Requirement: View

The field widget SHALL have a View option with "2D" and "3D", which it MUST infer: 3D when it has a camera, parts, or mechanism binding, and 2D otherwise. A control for the View option SHALL float over the bottom-right corner of the view, shown like the measuring tool buttons, and in 3D a Reset view button MUST take the measuring tools' place. Switching views MUST keep the widget's bindings, roles, connections, colors, and options.

#### Scenario: Robot pose

- **WHEN** the user double-clicks `/Drive/Pose`, a `Pose2d` entry
- **THEN** a field widget shows it in 2D

#### Scenario: Add a mechanism

- **GIVEN** a field widget showing `/Drive/Pose` in 2D
- **WHEN** the user binds `/Robot/Arm/Mechanism`, a `Mechanism2d` entry
- **THEN** the widget switches to 3D

#### Scenario: Back to 2D

- **GIVEN** a field widget in 3D bound to `/Drive/Pose` and `/Robot/Components`, as parts
- **WHEN** the user picks 2D
- **THEN** `/Drive/Pose` is drawn on the top-down field
- **AND** `/Robot/Components` is marked "3D only" in the legend

### Requirement: Switching views animates the camera

Unless the system reduces motion, switching between 2D and 3D SHALL move the 3D camera between its view and looking straight down at what the 2D view shows, flattening the field into the 2D drawing. The views MUST fade into each other as the camera leaves or approaches the top-down view, while the fields still line up. Switching to 3D MUST keep showing 2D until the 3D model is drawn, or isn't available. A camera matched to video MUST switch to 2D without animating.

#### Scenario: Switch a zoomed-in field to 3D

- **GIVEN** a field widget zoomed in on the blue hub in 2D
- **WHEN** the user switches it to 3D
- **THEN** the camera starts looking straight down at the blue hub at the same zoom
- **AND** it rises and turns to its 3D view

#### Scenario: Change your mind

- **GIVEN** a field widget's camera is rising from 2D to 3D
- **WHEN** the user switches it back to 2D
- **THEN** the camera turns around from where it is and goes back down

#### Scenario: Reduced motion

- **GIVEN** the system reduces motion
- **WHEN** the user switches a field widget to 3D
- **THEN** the 3D view appears without the camera moving

### Requirement: Switching views keeps the view

Switching to 2D SHALL zoom the 2D view to what the 3D camera looks at, as close as the 2D view allows. Switching to 3D after moving the 2D view SHALL point the 3D camera at what the 2D view shows from the direction it last looked from, or at the whole field when the 2D view shows all of it. Like the 3D camera's view, this MUST NOT be saved with the dashboard.

#### Scenario: Zoomed into a corner

- **GIVEN** the user zoomed the 3D camera into the red hub
- **WHEN** the user switches to 2D
- **THEN** the 2D view is zoomed in on the red hub

#### Scenario: Panned in 2D

- **GIVEN** the user switched a zoomed-in field to 2D and panned to the trench
- **WHEN** the user switches back to 3D
- **THEN** the 3D camera looks at the trench at about the same zoom

### Requirement: View shortcuts

Pressing `2` or `3` SHALL switch the field widget under the pointer to 2D or 3D, respectively, unless the user is typing in a text field. Pressing the key for the current view MUST leave it unchanged. The keys SHALL appear only in the corresponding view segment's hover tooltip, and MUST be hidden in the phone layout or with a coarse primary pointer.

#### Scenario: Switch the hovered field with the keyboard

- **GIVEN** two field widgets are showing 2D
- **WHEN** the user hovers one and presses `3`
- **THEN** only that widget switches to 3D
- **AND** pressing `2` without moving the pointer switches it back to 2D

### Requirement: Field controls on touch

With a coarse primary pointer, the field toolbar SHALL keep its compact visual sizing while tap targets extend toward 44 by 44 CSS pixels without overlapping adjacent controls. Separate controls SHALL have a consistent 8 CSS pixel horizontal gap; the view segments remain grouped in one control. Tool buttons MAY use icons in narrow panes.

Field tool tooltips SHALL omit keyboard shortcuts and modifier instructions in the phone layout or with a coarse primary pointer.

#### Scenario: Use the measurement tools on a phone

- **GIVEN** the 2D field toolbar is shown on a phone with a touch pointer
- **THEN** Distance, Angle, Pencil, and the grouped view selector have equal horizontal gaps when on the same row
- **WHEN** the user taps the extended hit area of Angle
- **THEN** only Angle is selected
- **AND** if its tooltip is shown, it describes measuring the angle without mentioning shortcuts or Shift

### Requirement: WPILib coordinates

The field widget SHALL have a WPILib coordinates option for the convention poses are logged in. "2026" MUST put the origin at the blue alliance wall's corner on the scoring table side, with +X toward the red alliance. "2027" MUST put the origin at the center of the field, with +X toward the blue alliance. Measurements and the cursor position readout MUST use the same coordinates as poses.

#### Scenario: 2026 origin

- **GIVEN** the WPILib coordinates option is "2026" and the Orientation option is "Blue left"
- **AND** a `Pose2d` entry at (0, 0) with a 0° rotation
- **THEN** the robot is centered on the bottom-left corner of the field boundary, facing right

#### Scenario: 2027 origin

- **GIVEN** the WPILib coordinates option is "2027" and the Orientation option is "Red left"
- **AND** a `Pose2d` entry at (0, 0) with a 0° rotation
- **THEN** the robot is centered on the center of the field, facing right toward the blue alliance

### Requirement: Inferred coordinates

The WPILib coordinates option SHALL be inferred from the WPILib version the robot published, to NetworkTables by WPILib or in its system stats by AdvantageKit: "2027" from WPILib 2027's first beta onward, since its alphas still used 2026's coordinates, and "2026" otherwise.

#### Scenario: Inferred from a 2027 log

- **GIVEN** a log where `/Robot/WPILibVersion` is `2027.0.0-beta-1`
- **THEN** the WPILib coordinates option is "Auto (2027)"

#### Scenario: Inferred from an AdvantageKit log

- **GIVEN** an AdvantageKit log where `/SystemStats/Versions/WPILib` is `2027.0.0-beta-1`
- **THEN** the WPILib coordinates option is "Auto (2027)"

#### Scenario: Inferred from an alpha log

- **GIVEN** a log where `/Robot/WPILibVersion` is `2027.0.0-alpha-8`
- **THEN** the WPILib coordinates option is "Auto (2026)"

### Requirement: Orientation

The field widget SHALL have an Orientation dropdown with **Blue left**, **Red left**, **Blue top**, and **Red top**. The chosen alliance MUST appear at the named edge, with the field, its drawings, and the minimap rotated together. The cursor readout and measurements MUST still use the selected WPILib coordinates. Auto SHALL put +X down in the phone layout, and to the right elsewhere.

#### Scenario: Open a dashboard on a phone

- **GIVEN** a dashboard with two fields using 2026 coordinates, one set to Auto and the other to Red left
- **WHEN** Studio switches into the phone layout
- **THEN** the first field switches to Blue top and the second stays Red left

#### Scenario: Red left

- **GIVEN** the WPILib coordinates option is "2026" and the Orientation option is "Red left"
- **AND** a `Pose2d` entry at (0, 0) with a 0° rotation
- **THEN** the red alliance is on the left
- **AND** the robot is centered on the top-right corner of the field boundary, facing left
- **AND** the cursor position readout still shows field coordinates

#### Scenario: Blue top

- **GIVEN** the WPILib coordinates option is "2026" and the Orientation option is "Blue top"
- **AND** a `Pose2d` entry at (0, 0) with a 0° rotation
- **THEN** the blue alliance is at the top of the portrait field
- **AND** the robot is centered on the top-left corner of the field boundary, facing down

### Requirement: Zoom and pan

In 2D, scrolling or pinching over the field SHALL zoom in and out around the pointer, from the whole field up to 8×. Dragging the zoomed field MUST pan it. The field MUST NOT pan past the edges of the view, or leave empty the space it covers when it isn't zoomed. Double-clicking SHALL reset the view. Drawings MUST zoom with the field, including the width of their lines, so they keep their look at every zoom.

#### Scenario: Zoom to a robot

- **WHEN** the user scrolls up with the pointer over a robot
- **THEN** the field zooms in and the robot stays under the pointer

#### Scenario: Reset

- **GIVEN** the user has zoomed in
- **WHEN** the user double-clicks the field
- **THEN** the whole field is shown again

### Requirement: Middle-drag to pan

In 2D, dragging the zoomed field with the middle mouse button SHALL pan it like a plain drag, even while a tool is selected. Middle-dragging over a drawing MUST NOT remove it like middle-clicking it does.

#### Scenario: Pan while measuring

- **GIVEN** the user has zoomed in and selected the distance tool
- **WHEN** the user drags the field with the middle mouse button, starting on the robot drawn for `/Drive/Pose`
- **THEN** the field pans without measuring
- **AND** the widget still shows `/Drive/Pose`

### Requirement: Field controls reference

An unbound Field SHALL show a compact, non-interactive controls reference above the cursor position. It MUST use short labels: touch gestures for a coarse primary pointer, or one set for mouse and trackpad otherwise. The reference and the scene's accessible instructions MUST omit keyboard shortcuts in the phone layout and with a coarse primary pointer. The reference MUST NOT show with any bound entries, during capture, or during a video camera match. It MAY be hidden if too narrow to read.

#### Scenario: Read the reference in 3D

- **GIVEN** the quick reference is visible in 3D
- **THEN** it describes how to orbit, pan, and zoom
- **AND** in the desktop layout with a fine primary pointer, it shows keyboard shortcuts as keycaps without a focus instruction

#### Scenario: Read the reference on a touch device

- **GIVEN** the quick reference is visible and the primary pointer is coarse
- **THEN** it shows touch gestures without mouse, trackpad, or keyboard hints

### Requirement: Field controls reference timing

For an unbound Field, the reference SHALL appear on creation and once more after about three seconds without input following a scene interaction. It SHALL fade out as soon as interaction resumes or after about five seconds on screen, whichever comes first. It MUST NOT reappear repeatedly while idle, react to incoming data or playback alone, or animate when reduced motion is enabled.

#### Scenario: Learn while exploring

- **WHEN** the user creates a Field widget without binding entries
- **THEN** the reference appears without needing any entries or pointer input
- **WHEN** the user starts dragging the view
- **THEN** the reference fades away
- **WHEN** the user stops interacting for about three seconds
- **THEN** the reference appears briefly, then fades away without repeating

### Requirement: Minimap

In 2D, while the user zooms or pans a zoomed-in field, a minimap of the whole field SHALL appear in the top-right corner beside or under the legend, outlining the part that's shown, and MUST fade out shortly after they stop. While the pointer is on the right side of the field, the minimap MUST move to the top-left corner so it doesn't cover what the user is zooming into, and it MUST NOT switch sides while the pointer is near the middle.

#### Scenario: Minimap

- **GIVEN** the user has zoomed in on the blue half of the field
- **WHEN** the user drags to pan
- **THEN** a minimap shows the whole field with the blue half outlined
- **AND** it fades out after the user stops panning

#### Scenario: Minimap avoids the pointer

- **GIVEN** the pointer is in the top-right of the field
- **WHEN** the user zooms
- **THEN** the minimap is in the top-left corner

### Requirement: Robots

In 2D, each robot SHALL be drawn as a rectangle the size of its Robot's [dimensions](../widget-robot/spec.md#requirement-robot-dimensions), centered on its pose, rotated by its heading (counterclockwise positive), with bumpers in the entry's color around a dark body and a white arrow pointing toward its front. Ghosts MUST be drawn like robots, but see-through. `Pose3d` robots and ghosts MUST be drawn at their yaw, ignoring height, pitch, and roll.

#### Scenario: Turned left

- **GIVEN** a `Pose2d` entry with a 90° rotation
- **THEN** the robot's front points toward the top of the widget

#### Scenario: 3D pose

- **GIVEN** a `Pose3d` entry 0.5 m off the floor, pitched 10°, with a 45° yaw
- **THEN** the robot is drawn at its X and Y position, rotated 45°

#### Scenario: Long robot

- **GIVEN** a field widget showing `/Drive/Pose` as a robot whose `dimensions` are 1.1 m long and 0.7 m wide
- **AND** the pose's rotation is 0°
- **THEN** the robot is drawn 1.1 m along field +X and 0.7 m along field +Y

### Requirement: Points and paths

In 2D, each point SHALL be drawn as a 0.25 m dot in its binding's color. A pose point SHALL also have a solid arrow attached to the dot and pointing along its yaw. Both SHALL have a thin tonal outline derived from the binding's color. `Pose3d` and `Translation3d` entries MUST be drawn at their X and Y position, ignoring height. A path entry MUST be drawn as a line through its points in order. Lines SHALL keep the same on-screen width at any widget size.

#### Scenario: Turned pose point

- **GIVEN** a `Pose2d` entry drawn as a point with a 90° rotation in the default field orientation
- **THEN** its attached arrow points toward the top of the widget

#### Scenario: Empty array

- **GIVEN** a `Pose2d[]` entry drawn as points whose value at the cursor is empty
- **THEN** nothing is drawn for it
- **AND** it isn't dimmed in the legend

### Requirement: Shapes

Each `Rectangle2d` or `Ellipse2d` SHALL be drawn at its size as an outline over a light fill in the entry's color, centered on its center pose and rotated by its heading. Array entries MUST draw every shape in the array.

#### Scenario: Rotated rectangle

- **GIVEN** a `Rectangle2d` entry centered at (4, 2) with a 90° rotation, 2 m along its X and 1 m along its Y
- **THEN** a rectangle 1 m wide and 2 m tall is drawn centered on (4, 2)

### Requirement: Connections

A binding connected to a single pose or translation, its source, SHALL be drawn as usual, with a line from the source to each of its poses or translations in its color. A binding MAY be connected to from any number of sources. The lines MUST NOT be drawn while the source is hidden or has no value at the cursor.

#### Scenario: Seen tags

- **GIVEN** a field widget showing `/Drive/Pose` as a robot, and `/Vision/SeenTags`, a `Pose3d[]` entry, as points
- **WHEN** the user connects `/Drive/Pose` to `/Vision/SeenTags`
- **THEN** each seen tag is drawn as a point, with a line from the robot to it

#### Scenario: Hidden source

- **GIVEN** `/Drive/Pose` is connected to `/Vision/SeenTags`
- **WHEN** the user hides `/Drive/Pose`
- **THEN** the lines aren't drawn
- **AND** the connection is kept

### Requirement: Connect from the legend

Each field legend row of a binding that can be connected SHALL have a handle on its right edge, and dragging a handle onto another row MUST connect them, from the dragged row to the one it's dropped on. Dragging from an array onto a single pose or translation MUST connect the other way, since lines start at single positions, and dropping an array onto another array or a shape MUST do nothing. Dropping onto bindings that are already connected MUST do nothing.

#### Scenario: Connect a setpoint

- **GIVEN** a field widget showing `/Drive/Pose` as a robot and `/Drive/Setpoint` as a ghost
- **WHEN** the user drags the handle of `/Drive/Pose` onto `/Drive/Setpoint`
- **THEN** a line is drawn from the robot to the ghost

#### Scenario: Drag from an array

- **WHEN** the user drags the handle of `/Vision/SeenTags` onto `/Drive/Pose`
- **THEN** lines are drawn from the robot to each seen tag

### Requirement: Connect from the legend context menu

The Field legend row's context menu SHALL offer **Connect to…** next to **Disconnect** when both are available. It SHALL list only other rows that would produce a new valid connection by dragging from that row. Choosing a row MUST create the same connection, in the same direction, as dragging. The submenu MUST be omitted if there are no valid choices. Dragging the connection handle MUST still work.

#### Scenario: Connect without dragging

- **GIVEN** the Field shows `/Drive/Pose` as a robot and `/Vision/SeenTags` as points
- **WHEN** the user right-clicks `/Vision/SeenTags` in the legend and chooses **Connect to…** > `/Drive/Pose`
- **THEN** lines are drawn from the robot to the points
- **AND** that connection is no longer offered under **Connect to…**

### Requirement: Connections in the legend

The legend SHALL draw right-angled links to the right of the rows, over the handles and up to their centers, in the target's color. Links MUST NOT block drags from the handles. Vertically overlapping links MUST use separate lanes, with shorter spans routed first. Disjoint spans MAY share a lane. Hovering a vertical segment MUST highlight its link and fill both handles. Clicking it MUST remove only that link. A row's context menu SHALL offer to disconnect each of its links.

#### Scenario: Separate links from the same robot

- **GIVEN** `/Drive/Pose` is connected to `/Robot/Components` on the next row and `/Vision/SeenTags` two rows below
- **THEN** the link to `/Vision/SeenTags` bends farther out than the link to `/Robot/Components`
- **AND** either link can be removed without removing the other

#### Scenario: Remove a connection

- **GIVEN** `/Drive/Pose` is connected to `/Vision/SeenTags`
- **WHEN** the user clicks the link's vertical segment in the legend
- **THEN** the lines from the robot to the seen tags aren't drawn

### Requirement: Draw order

In 2D, shapes SHALL be drawn under paths, paths under connections, connections under points, points under ghosts, and ghosts under robots. Within a role, earlier bindings MUST be drawn on top of later ones.

#### Scenario: Robot over its path

- **GIVEN** a field widget showing `/Auto/Trajectory` as a path and `/Drive/Pose` as a robot on it
- **THEN** the robot is drawn on top of the path

### Requirement: Smooth playback

While the log plays, the field widget SHALL draw single `Pose2d`, `Pose3d`, `Translation2d`, and `Translation3d` entries, and number and `Rotation2d` entries in part axis roles, between the samples around the cursor, so robots and their parts move at the display's frame rate. Positions MUST move in a straight line and rotations MUST turn the shorter way around. While paused, scrubbing, or stepping, the widget MUST draw the latest value at or before the cursor.

#### Scenario: Between two odometry samples

- **GIVEN** `/Drive/Pose` is drawn as a robot, at x = 1 m and heading 170° at 1.000 s, and x = 1.1 m and heading -170° at 1.020 s
- **WHEN** the log plays through 1.005 s
- **THEN** the robot is drawn at x = 1.025 m with heading 175°
- **AND** when the log is paused at 1.005 s, it's drawn at x = 1 m with heading 170°

### Requirement: Jumps during smooth playback

During [smooth playback](#requirement-smooth-playback), a value MUST NOT be interpolated when the samples around the cursor are more than 100 ms apart, or when it moves faster than 10 m/s or turns faster than 6 turns a second between them, ex. when odometry is reset to a new pose. The earlier sample's value SHALL be drawn until the next sample instead. Arrays MUST NOT be interpolated, since their items can change from one sample to the next.

#### Scenario: Pose reset

- **GIVEN** `/Drive/Pose` jumps from the middle of the field to the starting line between two samples 20 ms apart
- **WHEN** the log plays between them
- **THEN** the robot stays in the middle of the field until the second sample, without sliding across the field

#### Scenario: Sparse vision estimates

- **GIVEN** `/Vision/EstimatedPose` is drawn as a point, with samples 300 ms apart
- **WHEN** the log plays between two of them
- **THEN** the point stays at the earlier estimate

### Requirement: Colors and legend

The field widget SHALL color each entry from the shared chart colors in binding order, and MUST show a legend listing each bound entry, one per line, with its color. Entries with no value at or before the cursor MUST be dimmed in the legend and not drawn.

#### Scenario: Entry without data

- **GIVEN** `/Vision/EstimatedPose` has no value before the cursor
- **THEN** it is dimmed in the legend
- **AND** nothing is drawn for it

#### Scenario: Remove a robot

- **WHEN** the user middle-clicks the robot drawn for `/Drive/Pose`
- **THEN** the widget stops showing `/Drive/Pose`

### Requirement: Legend layout in 2D

In 2D, the legend SHALL be above the field, unless the widget is wider than the field's shape, where it MUST be beside the field so the field isn't shrunk, and the field SHALL be centered in the widget unless the legend needs that space. Beside the field, the legend MUST be able to take all the width the field doesn't need at the widget's full height, and at least a third of the widget, so it only shortens names that don't fit there.

#### Scenario: Wide widget

- **GIVEN** a field widget in a short, wide pane
- **THEN** its legend is on the left of the field

#### Scenario: Very wide widget

- **GIVEN** a field widget much wider than the field, with room for the legend on either side of it
- **THEN** the field is centered in the widget, with the legend on its left

#### Scenario: Long names beside the field

- **GIVEN** a field widget much wider than the field, bound to entries with names wider than a third of the widget
- **THEN** the legend shows their full names beside the field
- **AND** the field isn't shrunk

### Requirement: Zoomed field under the legend in 2D

In 2D, the zoomed field MUST extend under the legend instead of leaving its side of the widget empty, and the legend MUST stay on top of it with an opaque background.

#### Scenario: Zoomed under the legend

- **GIVEN** a field widget in a short, wide pane with its legend on the left
- **WHEN** the user zooms in
- **THEN** the field fills the widget, including behind the legend
- **AND** the legend stays readable over it

### Requirement: Legend layout in 3D

In 3D, the scene SHALL fill the widget, and the legend MUST be in its top-left corner over the scene, only as large as its entries, with an opaque background. It MAY be as wide as the widget, but MUST leave the top-right corner to the follow chip while following.

#### Scenario: Legend over the scene

- **GIVEN** a field widget in 3D showing `/Drive/Pose`
- **THEN** the field fills the widget, with the legend over its top-left corner

### Requirement: Cursor position

A chip at the bottom left SHALL show X, Y and Z in meters with the copy shortcut. It SHALL fade in and out as the pointer enters and leaves. Snapped points SHALL use the target coordinates. Free points in 2D SHALL use zero height. Pressing ⌘C (Ctrl+C on Windows and Linux) over the field MUST copy `x, y, z`. The chip SHALL briefly show "Copied" only on success.

#### Scenario: Switch views without moving the pointer

- **GIVEN** the pointer is over a position on the field
- **WHEN** the user presses `2` or `3` to switch views without moving the pointer
- **THEN** the readout and copy shortcut use the new view's coordinates under the pointer
- **AND** the readout and shortcut are hidden if there is no position to show

#### Scenario: Copy a position

- **GIVEN** the pointer is over the center of the field
- **WHEN** the user presses ⌘C
- **THEN** `8.27, 4.03, 0.00` is copied

### Requirement: Copy coordinates from the field menu

When a right-click or long-press opens the field view's context menu over a valid field position in 2D or 3D, the menu SHALL offer "Copy coordinates". It MUST copy the position where the menu opened in the same `x, y, z` format as the shortcut. The item MUST be omitted if the menu opens without a valid position.

#### Scenario: Copy the point where the menu opened

- **GIVEN** the user opens the field view's context menu over the center of the field
- **WHEN** the user moves the pointer to "Copy coordinates" and selects it
- **THEN** `8.27, 4.03, 0.00` is copied

### Requirement: Measuring tool buttons

Buttons on an opaque chip in the bottom-right corner SHALL show Distance and Pencil in both views and Angle in 2D. Each button SHALL show its shortcut, toggle its tool when clicked and indicate when the tool is active. On devices that support hover, the buttons SHALL only be visible while the field widget is hovered, focus is within it, or a measuring tool is selected.

#### Scenario: Leave an idle field

- **GIVEN** no measuring tool is selected and focus is outside the field widget
- **WHEN** the pointer leaves the widget
- **THEN** the measuring buttons and their shortcut hints are hidden without resizing the field

#### Scenario: Controls don't cover the unzoomed field

- **GIVEN** a 2D field widget in a short, wide pane, where the field's height limits its size
- **THEN** the unzoomed field fits above the cursor position and buttons
- **WHEN** the user zooms in
- **THEN** the field extends under them

#### Scenario: Click to measure

- **WHEN** the user clicks the Distance button
- **THEN** dragging on the field measures distance
- **AND** the Distance button is shown as active

### Requirement: Measuring

While the pointer is over the field, `M` SHALL activate Distance in either view and `A` SHALL activate Angle in 2D. Dragging or picking two endpoints SHALL add a measurement. Measurement lines and endpoints SHALL be white with a black outline. Angle SHALL show the signed angle counterclockwise from +X and draw an arc from +X.

#### Scenario: Measure a distance

- **WHEN** the user presses `M` and drags from (2, 2) to (5, 6)
- **THEN** a line between them is labeled `5.00 m`

#### Scenario: Measure an angle

- **WHEN** the user presses `A` and drags from (2, 2) to (3, 3)
- **THEN** the line is labeled `45.0°`

#### Scenario: Pick endpoints separately

- **GIVEN** the user is measuring angles
- **WHEN** the user clicks the field without dragging
- **THEN** the first endpoint is marked
- **AND** clicking a different point completes the angle

### Requirement: Distance components

Distance SHALL show the straight-line length in meters beside the line, including height in both views. Drawing, hovering or selecting a distance SHALL show length and right-aligned ΔX and ΔY in the corner, plus ΔZ for height changes and XY when it differs from the rounded length. Dashed guides SHALL show X and Y in 2D or horizontal distance and height in 3D when they form a triangle. Vertical distances MUST remain readable from above.

#### Scenario: Measure a raised target

- **WHEN** the user picks points 3 m apart horizontally with a rise of 4 m
- **THEN** the distance is 5 m and the expanded readout includes the horizontal distance and rise
- **AND** switching to 3D shows the same endpoints with a right triangle

### Requirement: Temporary annotations

Free picks SHALL use the floor in 2D and the nearest opaque static field surface in 3D. The perimeter, AprilTag sheets, nets, robots and game pieces MUST NOT intercept picks, even when opaque. Distances SHALL remain visible through geometry and across views. Changing views SHALL clear angles, sketches and history. Switching tools SHALL preserve annotations. Exiting SHALL clear annotations and history. Marks MUST NOT persist.

#### Scenario: Switch views

- **WHEN** the user switches from 2D to 3D with a sketch and a distance
- **THEN** only the distance remains

### Requirement: Editing annotations

Clicking a measurement or sketch SHALL select it. Backspace, Delete or the trash button in the upper-right corner SHALL remove the selection. Escape SHALL cancel a pending gesture first, then deselect, then exit the tool. While the pointer is over the active field, Undo and Redo SHALL apply to additions and deletions across tools.

#### Scenario: Select a distance

- **WHEN** the user presses and releases a distance label
- **THEN** the readout keeps showing that distance throughout the click
- **AND** Copy and Delete appear in the readout

#### Scenario: Copy a measurement

- **WHEN** the user selects a distance or angle and clicks Copy
- **THEN** the clipboard contains the displayed number in meters or degrees without the unit
- **AND** the coordinate shortcut still copies the position under the pointer

#### Scenario: Cancel a measurement

- **GIVEN** a completed sketch and a pending first endpoint
- **WHEN** the user presses Escape
- **THEN** the sketch remains and the user can start another measurement

#### Scenario: Undo a deletion

- **WHEN** the user selects a sketch, presses Backspace and then uses Undo
- **THEN** the sketch returns
- **AND** Redo removes it again

#### Scenario: Stop measuring

- **GIVEN** the user is measuring distances
- **WHEN** the user presses Escape
- **THEN** the measurement is removed and dragging pans again

### Requirement: Snap measurements

Distance and Angle SHALL mark nearby targets and show the name of the current snap candidate. Both endpoints SHALL snap in screen space to visible positions and the season's physical landmarks for both alliances. Overlapping targets SHALL offer a choice by name. Alt SHALL bypass snapping. Shift SHALL constrain the horizontal direction to a multiple of 45° while preserving horizontal length.

#### Scenario: Measure to the depot

- **WHEN** the user measures from the carpet to either 2026 depot
- **THEN** the height difference is zero even with staged fuel visible

#### Scenario: Measure from a staged piece

- **GIVEN** the 2023 or 2024 field with Staged game pieces on
- **WHEN** the user measures from a starting piece on the carpet
- **THEN** the endpoint snaps to the center of the cube, cone or note
- **AND** the five 2024 centerline notes each have a single target shared by both alliances

#### Scenario: Measure between stage corners

- **GIVEN** the 2024 field with Staged game pieces off
- **WHEN** the user measures across a stage
- **THEN** all three truss feet on each stage remain selectable at carpet level
- **AND** the hidden notes have no snap targets

#### Scenario: Select a scoring level

- **WHEN** multiple reef levels overlap at the selected location on the 2025 field
- **THEN** the user can select the intended level by name
- **AND** the measurement uses the selected height even in 2D

#### Scenario: Snap to 45°

- **WHEN** the user presses `M` and drags from (2, 2) toward (5, 2.3) while holding Shift
- **THEN** the line ends level with (2, 2), at about (5.01, 2)

### Requirement: Track measurement endpoints

A snapped single pose or translation SHALL follow playback using its logged coordinates. Free picks, landmarks and array elements SHALL stay fixed. If a tracked position becomes unavailable, the measurement SHALL disappear until the position returns. In Distance, hovering a connection SHALL preview its distance and clicking it SHALL measure its endpoints.

#### Scenario: Compare two moving positions

- **WHEN** the user clicks a link between two poses with Distance active and scrubs through the log
- **THEN** the measurement follows both positions
- **AND** deleting the selected measurement removes it without disconnecting the poses

### Requirement: Pencil tool

In 2D and 3D, the Pencil button over the view SHALL toggle freehand drawing and show its `P` shortcut. Pressing `P` while the pointer is over the view MUST also toggle it. While Pencil is active, a primary drag MUST draw a freehand line on the field instead of panning or orbiting. The line SHALL stay anchored to the field as the view moves and SHALL NOT be saved with the dashboard.

#### Scenario: Sketch on the field

- **WHEN** the user presses `P` and drags along a curved route on the field
- **THEN** a line follows the route as they draw and stays visible after they release

#### Scenario: Add or clear a sketch

- **GIVEN** Pencil is active and a line is visible
- **WHEN** the user draws again
- **THEN** both strokes remain visible
- **AND** toggling Pencil off, pressing Escape over the view, or switching views clears both strokes

### Requirement: 3D field

In 3D, the field widget SHALL draw a 3D model of the same season's field as 2D, from FIRST's official field CAD, with its field elements, tape lines, and AprilTags. The carpet SHALL be the same neutral gray as the 2D field's background in every theme, and the space around the field MUST use the pane's background. The scene SHALL use the robot widget's lighting: soft, fixed as the camera moves, and low-gloss, keeping the model's colors.

#### Scenario: Field elements

- **GIVEN** a field widget in 3D showing the 2026 field
- **THEN** the field's elements, like the hubs and bumps, are drawn at their height

### Requirement: Field element colors in 3D

In 3D, field elements SHALL look like they do on the real field, even where the field's CAD differs: clear plastic and netting MUST be see-through, so what's behind them shows, aluminum MUST be gray rather than white, and parts the CAD colors wrong MUST be drawn in their real colors.

#### Scenario: Charge station

- **GIVEN** a field widget in 3D showing the 2023 field
- **THEN** the charge stations' polycarbonate top and ramps are see-through, showing the gray aluminum frame under them

#### Scenario: Reef and barge

- **GIVEN** a field widget in 3D showing the 2025 field
- **THEN** the reefs have purple branches on a black base
- **AND** the field behind the barge can be seen through its net

### Requirement: AprilTags in 3D

In 3D, each of the field's AprilTags SHALL show its pattern from the season's tag family at the season's size, readable by AprilTag detectors, with its ID printed below it, at its pose in WPILib's AprilTag layout for the field, so the tags a robot's cameras see can be found on the field. The 2023 field's tags MUST be from the 16h5 family with a 6 in. black square, and later fields' from the 36h11 family with a 6.5 in. black square.

#### Scenario: Zoom to a hub

- **GIVEN** a field widget in 3D showing the 2026 field
- **WHEN** the user zooms in on the side of the blue hub facing the scoring table
- **THEN** tags 27 and 18 are drawn on it, left to right, each with its ID below it

#### Scenario: 2023 tags

- **GIVEN** a field widget in 3D showing the 2023 field
- **WHEN** the user zooms in on a grid
- **THEN** its tag is drawn with a 4 by 4 grid of squares inside its black border, as on the real field

### Requirement: Field border

In 3D, the driver station glass, the field perimeter's other clear plastic, and the human player outpost glass SHALL be clearer than in the field's CAD, so the field can be seen through them. The field widget SHALL have a Field border option, Solid by default, and See-through MUST draw the guardrails and alliance walls, including the driver stations, mostly clear. It MUST only apply in 3D.

#### Scenario: See-through border

- **GIVEN** a field widget in 3D showing the 2026 field
- **WHEN** the user picks See-through for Field border
- **THEN** the guardrails and alliance walls are faint and the field and robots behind them are clearly visible
- **AND** the hubs, towers, and outposts are drawn as before

### Requirement: Staged game pieces

The field widget SHALL have a Staged game pieces option, on by default, that draws the game pieces where they're staged at the start of a match, in 2D and 3D. Hiding staged pieces SHALL also hide their snap targets.

#### Scenario: Turn off staged game pieces

- **GIVEN** a field widget in 3D
- **WHEN** the user turns off Staged game pieces in its options
- **THEN** the field is drawn without the staged game pieces

#### Scenario: Turn off staged game pieces in 2D

- **GIVEN** a field widget in 2D, zoomed in on a staged game piece
- **WHEN** the user turns off Staged game pieces in its options
- **THEN** the field under it is drawn where the game piece was

### Requirement: Loading the 3D field

The current season's 3D field model MUST be available offline, see [Past seasons offline](#requirement-past-seasons-offline) for others. When opening a dashboard with a 3D field, the model and renderer SHALL start loading in parallel without blocking the dashboard. In 2D, the widget SHALL start loading both shortly after it appears. If the model is still loading when the 3D scene can draw, the scene SHALL draw the top-down field drawing on its floor.

#### Scenario: Switch to 3D

- **GIVEN** a field widget has been open in 2D for a few seconds
- **WHEN** the user switches it to 3D
- **THEN** the 3D field is drawn right away

#### Scenario: Offline

- **GIVEN** the web app was installed and the device is offline
- **WHEN** the user switches a field widget to 3D
- **THEN** the 3D field is drawn

### Requirement: 3D camera

In 3D, the field widget SHALL use a camera with perspective. Dragging MUST orbit, right-dragging MUST pan, and scrolling or pinching MUST zoom, with the robot widget's keyboard controls and faster zoom and pan with Shift. Double-clicking and the Reset view button SHALL reset the camera, animating unless the system reduces motion. Right-clicking without dragging MUST open the context menu.

#### Scenario: Reset the camera

- **GIVEN** the user has orbited the camera
- **WHEN** the user double-clicks the field
- **THEN** the camera goes back to its default view

#### Scenario: Split the pane

- **GIVEN** the user has orbited the camera
- **WHEN** the user splits the field widget's pane
- **THEN** the camera keeps its view

#### Scenario: Return to 3D

- **GIVEN** the user has orbited, panned, or zoomed the 3D camera
- **WHEN** the user switches to 2D and then back to 3D
- **THEN** the field is shown from the same viewpoint as before

### Requirement: Remember field views on this device

Studio MUST remember each field widget's 3D camera position, follow target, rotation choice and driver station, and 2D zoom and pan on this device across tab switches and app restarts. These settings MUST NOT be saved with the dashboard.

#### Scenario: Return to a moving robot

- **GIVEN** the user follows a robot and pans to keep it in the corner
- **WHEN** the user switches tabs and returns after the robot moves
- **THEN** the camera keeps following the robot in the same corner

### Requirement: 3D keyboard movement speed

Holding W, A, S, D, Q, or E MUST move the camera at a constant speed in meters per second, regardless of its position, unless it reaches a movement limit. Holding Shift MUST double that speed.

#### Scenario: Move sideways from near and far views

- **WHEN** the user holds D for the same amount of time from a zoomed-in and a zoomed-out view without reaching a movement limit
- **THEN** the camera travels the same distance in meters in both views

### Requirement: 3D default view

In 3D, the camera SHALL start a little above the side of the field, angled down, and turned so the field is oriented like the Orientation option's 2D view.

#### Scenario: Blue left

- **GIVEN** a field widget in 3D whose Orientation option is "Blue left"
- **THEN** the field is seen from the scoring table side, with the blue alliance on the left

#### Scenario: Red top

- **GIVEN** a field widget in 3D whose Orientation option is "Red top"
- **THEN** the field is seen from behind the blue alliance wall, with the red alliance farthest away

### Requirement: 3D camera limits

In 3D, scrolling SHALL zoom toward the pointer at a speed set only by how far the camera is from the field, faster from far away and steady near it. Panning without Shift MUST keep what's under the pointer under it, and orbiting MUST pivot around the center of the view, each treating anything past the field as at its far side. Inputs MUST keep the camera just above the floor and within about twice the default view's distance from the field's center, and MUST NOT otherwise stop it.

#### Scenario: Zoom into a hub

- **GIVEN** the default view
- **WHEN** the user scrolls to zoom in with the pointer on a hub
- **THEN** the camera moves toward the hub, quickly at first, then at a steady speed once it's near the field
- **AND** it keeps moving into the hub while the user keeps scrolling

#### Scenario: Zoom with the pointer over a robot

- **GIVEN** the camera is zoomed in near the field's center
- **WHEN** the user scrolls with the pointer on a nearby robot, then on the far alliance wall
- **THEN** the camera zooms at the same speed toward each

#### Scenario: Grab the field

- **WHEN** the user right-drags from a point on the field without reaching a movement limit
- **THEN** that point follows the pointer one-to-one at any zoom level

#### Scenario: Pan from beyond the field

- **GIVEN** the camera is low beside the field
- **WHEN** the user right-drags from a point near the horizon, past the field
- **THEN** the field moves with the pointer as if grabbed at its far side

#### Scenario: Orbit below the floor

- **WHEN** the user drags to orbit the camera down past the floor
- **THEN** the camera stops just above the floor

### Requirement: Follow a robot

In 3D, a robot's or ghost's context menu, on the field or in the legend, SHALL offer to follow it. By default, the camera MUST move with the robot without turning. Orbiting and zooming MUST work around the robot. Panning MUST move the view relative to the robot and keep following it. A chip in the widget SHALL show which entry is followed, with a button to stop. Following MUST stop when the user resets the view, or hides or removes the followed entry.

#### Scenario: Follow a turning robot

- **GIVEN** the user follows `/Drive/Pose`
- **WHEN** the robot drives forward and turns 90°
- **THEN** the camera moves with the robot
- **AND** the view direction doesn't change

#### Scenario: Pan while following

- **GIVEN** the user follows `/Drive/Pose`
- **WHEN** the user right-drags the scene to put the robot in the corner of the view
- **AND** the robot drives forward
- **THEN** the camera moves with the robot, keeping it in the corner

### Requirement: Follow rotation

While moving with the robot, both follow menus SHALL offer a "Follow rotation" checkbox. When checked, the camera MUST turn with the robot, preserving the current viewing angle relative to its heading.

#### Scenario: Turn in place

- **GIVEN** the user follows a robot and checks "Follow rotation"
- **WHEN** the robot turns in place
- **THEN** the camera turns by the same angle and the robot stays in the same place on screen

### Requirement: Follow from a driver station

In 3D, a robot's or ghost's context menu SHALL also offer to follow it from any of the six driver stations, marking the robot's own when NetworkTables' FMSInfo logs it. The camera MUST stay at a driver's eye height behind the station and turn smoothly to keep the robot centered, so noise in its pose doesn't shake the view. The chip SHALL name the station. Orbiting, panning, or zooming MUST stop following, moving the camera from where it is.

#### Scenario: Watch from the driver station

- **GIVEN** a field widget showing the 2026 field, and a log where FMSInfo says the robot is in Red 1
- **WHEN** the user follows `/Drive/Pose` from the robot's driver station
- **THEN** the field is seen from behind the red alliance wall, on its scoring table side
- **AND** the camera turns as the robot drives so it stays in the center of the view

#### Scenario: Driver stations of a mirrored field

- **GIVEN** a field widget showing the 2024 field, whose red half mirrors blue's
- **WHEN** the user follows `/Drive/Pose` from Red 1
- **THEN** the field is seen from behind the red alliance wall, on the side away from the scoring table, across from Blue 1

#### Scenario: Zoom to stop following

- **GIVEN** the user follows `/Drive/Pose` from Blue 2
- **WHEN** the user scrolls the scene
- **THEN** the camera zooms from Blue 2 and stops following the robot

#### Scenario: Click while following

- **GIVEN** the user follows `/Drive/Pose` from Blue 2
- **WHEN** the user clicks or right-clicks the scene without dragging
- **THEN** the camera keeps following the robot from Blue 2

### Requirement: Follow from the legend

In 3D, each robot's and ghost's legend row SHALL have a camera button after its robot that opens the same follow choices as its context menu's Follow submenu, with the current one checked and the button highlighted while it's followed. Unchecking the current one MUST stop following. It MUST NOT be shown while the camera is matched to video.

#### Scenario: Choose a driver station

- **WHEN** the user opens either follow menu
- **THEN** the top row shows Red 1, Red 2 and Red 3, and the bottom row shows Blue 1, Blue 2 and Blue 3
- **AND** the order stays the same for every season and field orientation

#### Scenario: Follow from the legend

- **GIVEN** a field widget in 3D showing `/Drive/Pose`
- **WHEN** the user clicks the camera button on its legend row and picks Blue 2
- **THEN** the camera follows `/Drive/Pose` from Blue 2
- **AND** the button is highlighted

### Requirement: Field of view

The field widget SHALL have a Field of view slider and numeric input for the 3D camera's vertical field of view from 30° to 90° in 1° steps, defaulting to 45°. Changing it MUST keep the camera where it is, and the default view MUST frame the field at any field of view. A camera matched from a video frame MUST use the video's field of view instead.

#### Scenario: Enter an exact field of view

- **WHEN** the user types 52 in the Field of view input and presses Enter
- **THEN** the slider and 3D camera both use 52°

#### Scenario: Narrow field of view

- **GIVEN** a field widget in 3D following `/Drive/Pose` from Blue 2
- **WHEN** the user moves the slider from 45° to 37°
- **THEN** the robot looks larger, seen from the same place

### Requirement: Live feeds on the 3D field

A Camera binding SHALL use its `Pose3d` as the camera's field-relative pose, with +X forward and +Z up in camera coordinates. In 3D, the widget SHALL show the latest frame on a plane 0.5 m forward of the lens, with lines from the lens to the corners. It MUST keep the frame's aspect ratio without cropping or correcting lens distortion.

#### Scenario: Two live cameras

- **GIVEN** two `Pose3d` entries set to Camera with different advertised feeds
- **WHEN** the 3D field follows live data
- **THEN** each feed is drawn in front of its own pose
- **AND** changing one camera's horizontal field of view resizes only that feed's plane and frustum, without moving the field viewer

### Requirement: Camera entry options

A Camera binding's legend options SHALL pick a CameraServer feed by name from those advertised on the selected live connection and set a horizontal field of view, defaulting to 70°. Each binding MUST save its own camera name and field of view with the dashboard, not a stream URL.

#### Scenario: Reopen a shared dashboard

- **GIVEN** a dashboard link with a Camera binding set to `Front` at 81°
- **WHEN** the recipient connects to a robot that advertises `Front` at a different URL
- **THEN** Studio uses the newly advertised feed and draws it at 81°

### Requirement: Camera entry availability

The image and frustum MUST only appear while the binding and pane are visible, the timeline follows live data, and both the pose and feed are available. The legend SHALL explain why a configured camera is not showing. Studio MUST NOT record frames or show them in video exports.

#### Scenario: Pause the live timeline

- **GIVEN** a 3D field showing a live camera
- **WHEN** the user pauses live follow
- **THEN** the frame and frustum disappear, the legend indicates the feed is live only, and other field drawings remain available
- **AND** resuming live follow shows the next available frame without changing the saved camera settings

### Requirement: 3D robots

In 3D, each robot and ghost SHALL be drawn at its pose, including height, pitch, and roll for `Pose3d` entries, as its binding's Robot. Ghosts MUST be drawn see-through, tinted all over in their entry's color with one opacity. Middle-clicking a robot or ghost MUST stop showing its binding, as in 2D.

#### Scenario: Tipped robot

- **GIVEN** a `Pose3d` robot 0.2 m off the floor, rolled 15°
- **THEN** the robot is drawn 0.2 m off the floor, tipped 15° onto its side

### Requirement: Pick a robot on the field

In 3D, the Robot role in a pose's role menus SHALL open a submenu with the same Robot choices, "Add project…", "Refresh robots", "Edit robot…", and "Remove project" as the robot widget's Robot option, and show the Robot it's drawn as. Picking a Robot MUST also draw the binding as a robot. Robots' legend rows SHALL show their Robot instead of their role, ex. "581 2026 (ghost)".

#### Scenario: Point to robot

- **GIVEN** a 3D field widget showing `/Vision/Pose` as a point
- **WHEN** the user opens **Robot** in its role menu and picks "581 2026"
- **THEN** it's drawn as the robot "581 2026"

### Requirement: Robot per binding

A robot or ghost without a Robot MUST use the first robot binding's Robot, then the field robot default. A Robot whose project isn't added on this device MUST be drawn as the swerve drivebase, with a note on its legend row in 3D. In 2D, a binding's Robot MUST only change its size.

#### Scenario: Setpoint ghost

- **GIVEN** a field widget showing `/Drive/Pose` as the robot "581 2026"
- **WHEN** the user binds `/Drive/Setpoint`, a `Pose2d` entry
- **THEN** it's drawn as a see-through "581 2026" robot in its entry's color

#### Scenario: Two robots

- **GIVEN** a field widget showing `/Drive/Pose` as the robot "581 2026"
- **WHEN** the user picks "Swerve drivebase" in the legend row of `/Opponent/Pose`
- **THEN** `/Drive/Pose` is still drawn as "581 2026"

### Requirement: Field robot default

A new field widget SHALL save the robot picked last on the device, as a new robot widget does, so others see the same robot. Robots and ghosts without a Robot, when the first robot binding has none either, MUST be drawn as it, or as the built-in swerve drivebase when it has none.

#### Scenario: Last picked robot

- **GIVEN** the user picked the robot "581 2026" in a robot widget
- **WHEN** they add a field widget showing `/Drive/Pose` in 3D
- **THEN** `/Drive/Pose` is drawn as "581 2026" without picking it

### Requirement: Appearance in the legend context menu

The Field legend row's context menu SHALL offer **Show as** when the binding has multiple valid roles or [can be a ghost](#requirement-ghosts-on-the-field), with the same choices and current selection as its legend dropdown, including the Robot submenu in 3D. The menu MUST affect only the selected binding.

#### Scenario: Draw a robot pose as a point

- **GIVEN** the Field shows `/Drive/Pose` as a robot
- **WHEN** the user right-clicks its legend row and chooses **Show as** > **Point**
- **THEN** the binding is drawn as a point rather than a robot
- **AND** **Point** is now the selected role

### Requirement: Parts and mechanisms on robots

Parts, part role, and mechanism bindings SHALL be drawn on the robots or ghosts they're connected from, as the robot widget draws them: part roles move their part, parts move other parts by index, and mechanisms are drawn on their plane. Connecting from the legend MUST attach them instead of drawing lines. With exactly one robot, unconnected parts and mechanisms MUST be drawn on it, and otherwise not drawn, with a note to connect them. A robot MUST use its first parts binding that isn't hidden.

#### Scenario: One robot

- **GIVEN** a field widget showing `/Drive/Pose` as its only robot
- **WHEN** the user binds `/Robot/Arm/Mechanism`, a `Mechanism2d` entry
- **THEN** the mechanism is drawn on the robot, moving with it

#### Scenario: Attach to a ghost

- **GIVEN** a field widget showing `/Drive/Pose` as a robot and `/Drive/Setpoint` as a ghost
- **WHEN** the user drags the handle of `/Robot/SetpointComponents`, as parts, onto `/Drive/Setpoint`
- **THEN** the ghost's parts are moved by `/Robot/SetpointComponents`

#### Scenario: Attach parts to an already linked robot

- **GIVEN** `/Drive/Pose` is a robot connected to `/Vision/SeenTags`
- **WHEN** the user drags between the handles of `/Drive/Pose` and `/Robot/Components`, as parts, in either direction
- **THEN** `/Robot/Components` is attached to the robot
- **AND** the connection to `/Vision/SeenTags` is kept

### Requirement: Parts from robot configs on the field

In 3D, each robot SHALL list its Robot's [parts from robot configs](../widget-robot/spec.md#requirement-parts-from-robot-configs) as bindings connected to it, from its own binding's source, saved as the robot widget does. Ghosts MUST NOT list them, so a setpoint ghost doesn't show measured mechanism positions; their parts only move from bindings connected to them. Each robot's part bindings MUST be grouped under its legend row, collapsed by default, with the number of parts, ex. "6 parts".

#### Scenario: Robot and setpoint

- **GIVEN** a field widget in 3D showing `/Drive/Pose` as a robot and `/Drive/Setpoint` as a ghost, both of a Robot whose part "Intake" has the entry `/Robot/Intake/Pose`
- **THEN** `/Drive/Pose` has a collapsed "1 part" group, and its intake is moved by `/Robot/Intake/Pose`
- **AND** the ghost's intake is drawn where the CAD placed it

#### Scenario: Two logs

- **GIVEN** a field widget in 3D showing `/Drive/Pose` from `qual12.wpilog` and from `qual18.wpilog` as robots
- **THEN** each robot's parts are moved by the entries in its own log

### Requirement: 3D drawings

In 3D, 2D types SHALL be drawn on the floor, and `Pose3d` and `Translation3d` points and paths at their height. Shapes and paths on the floor MUST be drawn just above it, so they don't flicker into it. Lines SHALL keep the same on-screen width, as in 2D. Connections MUST run between the drawn positions, from a robot's center.

#### Scenario: Path on the carpet

- **GIVEN** a `Translation2d[]` entry drawn as a path
- **THEN** its line follows the carpet without flickering into it

### Requirement: 3D point markers

3D points MUST be 0.25 m dots in their binding's color. Floor dots MUST rest on the carpet at their position. Elevated dots SHALL have a faint line down to the floor. Pose points MUST have an attached, solid arrow pointing along their full 3D heading. Dots and arrows SHALL use the same thin tonal outline color as in 2D. The arrow SHALL have a fixed size in the scene and foreshorten with the view.

#### Scenario: Game piece in the air

- **GIVEN** a `Translation3d` point at (4, 4, 1.5)
- **THEN** an outlined dot is drawn 1.5 m above (4, 4), with a line down to the floor
- **AND** it appears larger on screen as the camera moves closer

#### Scenario: Pose point on the floor

- **GIVEN** a `Pose3d` point on the floor
- **WHEN** the user orbits around it
- **THEN** its heading arrow stays attached to the dot

#### Scenario: Pitched pose point

- **GIVEN** a `Pose3d` point whose forward direction is pitched up
- **THEN** the arrow points up along that direction rather than lying flat on the field

### Requirement: Hidden drawings

In 3D, drawings MUST be hidden behind field elements and robots in front of them, like real objects.

#### Scenario: Path behind a hub

- **GIVEN** a path that passes behind a hub as seen from the camera
- **THEN** the part of the path behind the hub is hidden

### Requirement: Cursor position in 3D

In 3D, the cursor position SHALL be the snapped target or the nearest opaque field surface under the pointer. Pencil SHALL use the floor. Free picks MUST stay within the field boundary.

#### Scenario: Pointer over a hub

- **GIVEN** a field widget in 3D
- **WHEN** the pointer is over the top of a hub
- **THEN** the cursor position includes the height of the surface under the pointer

### Requirement: Camera matched to video

A field widget matched from a video frame SHALL switch to 3D and show the estimated camera position, orientation, field of view, and frame aspect ratio. The camera MUST stay there while the timeline and its drawings update. The match MUST NOT be saved with the dashboard. "Exit camera match" and double-click SHALL return to the ordinary 3D camera, and switching to 2D SHALL clear the match.

#### Scenario: Compare a log with video

- **GIVEN** a field widget matched to a video frame
- **WHEN** the user scrubs the log
- **THEN** the drawings update without moving the matched camera

#### Scenario: Match a field showing 2D

- **GIVEN** a field widget showing 2D
- **WHEN** it's matched to a video frame
- **THEN** it keeps showing 2D until the 3D model is drawn, then fades to the matched camera's view

### Requirement: Extension field overlays

On web and desktop, each field widget SHALL let users select named overlays in Widget options. Overlays start hidden. Studio MUST save the selected extension IDs and overlay names with that widget, preserve selections when an extension is missing and respect dashboard locks. Native mobile and public embeds MUST preserve selections without running extension code.

#### Scenario: Choose overlays for one view

- **GIVEN** two fields and an extension with separate trajectory and scoring zone overlays
- **WHEN** the user enables the trajectory on one field
- **THEN** only that field shows the trajectory, in both 2D and 3D, and neither field shows the scoring zone
- **AND** reopening the dashboard restores that choice

#### Scenario: Seek through processor geometry

- **GIVEN** an enabled overlay declared by a processor
- **WHEN** the user seeks or a live sample arrives
- **THEN** the field shows the latest frame at or before the cursor for each visible matching source, including an empty frame that clears the drawing
- **AND** the overlay follows changes in source alignment

#### Scenario: Publish geometry from a widget

- **WHEN** a widget publishes a named overlay
- **THEN** it replaces only that instance's previous shapes for the name
- **AND** unloading the instance removes its drawings

#### Scenario: Place and drag a waypoint

- **GIVEN** a widget or background worker has published a selected overlay, even an empty one
- **WHEN** the user clicks the field outside an interactive shape in 2D or 3D
- **THEN** each selected non-processor overlay's publisher receives its name and the field position in meters using the widget's coordinate convention
- **WHEN** the user drags a shape with an ID and `draggable: true`
- **THEN** only its publisher receives the name, ID and pointer position at drag start, during movement and on release or cancellation
- **AND** the drag does not click, seek, pan or orbit, even if the publisher redraws the overlay
- **AND** camera gestures and annotation tools do not send field clicks

#### Scenario: Draw and inspect shapes

- **WHEN** an extension supplies points, circles, lines, arrows, paths, polygons, text or bundled GLB model instances
- **THEN** the field uses its coordinate convention, orientation and view to display them in meters, with elevation in 3D
- **AND** each model instance has its own pose, scale and opacity, with a position and heading marker in 2D
- **AND** hovering shows the optional description and clicking seeks to the optional target and reports a widget or background worker shape's ID and field position in meters to its publisher
