# widget-robot Specification

## Purpose

Define the robot widget, which shows a robot's mechanisms and CAD model at the cursor, in 2D or 3D, so teams can see what the robot's mechanisms were doing. It's robot-relative: the robot never moves, and placing robots on the field is left to field widgets.

## Requirements

### Requirement: Robot inputs

The robot widget SHALL accept `Mechanism2d`, `Pose3d`, and `Pose3d[]` entries, and number and `Rotation2d` entries that [move parts](#requirement-part-axis), and any number of them MAY be bound.

#### Scenario: Mechanism and parts

- **WHEN** the user binds `/Robot/Arm/Mechanism`, a `Mechanism2d` entry, and `/Robot/Parts`, a `Pose3d[]` entry
- **THEN** both are listed in the widget's legend

### Requirement: View

The robot widget SHALL have a View option with "2D" and "3D", which it MUST infer: 2D when its entries are exactly one `Mechanism2d` entry, and 3D otherwise. The widget MUST also show a control for the View option inside the widget.

#### Scenario: One mechanism

- **WHEN** the user double-clicks `/Robot/Arm/Mechanism`, a `Mechanism2d` entry
- **THEN** a robot widget shows it in 2D

#### Scenario: Mechanism and parts

- **GIVEN** a robot widget showing `/Robot/Arm/Mechanism` in 2D
- **WHEN** the user binds `/Robot/Parts`, a `Pose3d[]` entry
- **THEN** the widget switches to 3D

#### Scenario: No entries

- **GIVEN** a robot widget with no bound entries, or no source
- **THEN** the robot is drawn in 3D instead of an empty state

### Requirement: Robot legend

The robot widget's legend SHALL list one entry per row in the top-left corner over the robot, only as large as its entries, so the robot MUST stay centered in the widget. A legend taller than about half the widget MUST scroll, and one wider than the widget beside the 3D view cube MUST shorten its names.

#### Scenario: Wide widget

- **GIVEN** a robot widget twice as wide as it is tall, with one mechanism
- **THEN** the mechanism is centered in the widget, with the legend in its top-left corner

### Requirement: 2D mechanism

In 2D, the robot widget SHALL draw the first `Mechanism2d` entry that isn't hidden, as WPILib's simulation GUI does: a canvas sized to the mechanism's dimensions, fit to the widget and filled with its background color. The legend MUST mark the widget's other entries "3D only".

#### Scenario: Show another mechanism

- **GIVEN** a robot widget in 2D showing `/Robot/Arm/Mechanism`, also bound to `/Robot/Elevator/Mechanism`
- **THEN** `/Robot/Elevator/Mechanism` is marked "3D only" in the legend
- **WHEN** the user hides `/Robot/Arm/Mechanism` from the legend
- **THEN** `/Robot/Elevator/Mechanism` is drawn

### Requirement: 2D ligaments

In 2D, each ligament SHALL be drawn as a line with rounded ends at its logged weight and color. Each root MUST start at its position, and each ligament MUST start at the end of its parent, at its angle counterclockwise from its parent's direction (from +X for ligaments on a root).

#### Scenario: Arm on a root

- **GIVEN** a `Mechanism2d` 3 wide and 2 tall, with a root at (1, 0.5) and a ligament on it 1 long at 90°
- **THEN** the ligament is drawn from (1, 0.5) straight up to (1, 1.5), with (0, 0) at the canvas's bottom-left corner

#### Scenario: Nested ligament

- **GIVEN** a ligament at 90° with a ligament on it at -90°
- **THEN** the second ligament points along +X

### Requirement: 2D zoom and pan

In 2D, scrolling or pinching over the mechanism SHALL zoom in and out around the pointer, from the whole canvas up to 8×. Dragging the zoomed mechanism MUST pan it, and it MUST NOT pan or zoom out past the edges of the canvas. Double-clicking SHALL reset the view. Lines MUST zoom with the mechanism, including their width.

#### Scenario: Reset

- **GIVEN** the user has zoomed in on a mechanism
- **WHEN** the user double-clicks it
- **THEN** the whole canvas is shown again

### Requirement: Robot controls reference

An unbound 3D Robot SHALL show a controls reference above its bottom controls. It MUST use the same [labels, input variants, and layout rules](../widget-field/spec.md#requirement-field-controls-reference) and [timing](../widget-field/spec.md#requirement-field-controls-reference-timing) as Field. It MUST NOT show in 2D, with any bound entries, or during capture.

#### Scenario: Learn the default 3D view

- **WHEN** the user creates a robot widget without binding any entries
- **THEN** the quick reference explains the 3D controls above the bottom controls
- **WHEN** the user starts orbiting the robot
- **THEN** the reference fades out, without blocking the drag

#### Scenario: Switch to 2D

- **WHEN** the user switches the Robot widget to 2D
- **THEN** it does not show the navigation reference, even in the empty state
- **AND** the 2D/3D toggle stays available

### Requirement: 3D scene

In 3D, the robot widget SHALL draw the robot at the origin, in WPILib's robot coordinates: the origin is the robot's center on the floor, +X points forward, +Y left, and +Z up. Distances in robot configs, poses, and mechanisms MUST be in meters. The scene SHALL show a 2.4 m grid on the floor, labeled "+X front" and "+Y left", over the pane's background, and its colors MUST follow the theme.

#### Scenario: Axes

- **GIVEN** a robot widget in 3D
- **THEN** the grid's labels show which way the robot's front and left are

#### Scenario: Axis labels behind controls

- **WHEN** an axis label moves behind the view cube or a widget control
- **THEN** the label does not show through the cube or control

### Requirement: 3D lighting

The scene SHALL use soft lighting that stays fixed as the camera moves. Imported robot models SHALL use low-gloss shading while keeping their exported base colors, opacity, and metalness.

#### Scenario: Orbit around a glossy robot

- **GIVEN** an imported robot whose CAD export uses glossy materials
- **WHEN** the user orbits the camera around it
- **THEN** the lighting stays fixed and the imported surfaces don't show sharp reflections that obscure detail

#### Scenario: Onshape export colors

- **GIVEN** a robot model exported as glTF straight from Onshape, which writes its sRGB colors as glTF's linear ones
- **THEN** its parts are drawn in the colors Onshape shows, not lighter

### Requirement: 3D camera

In 3D, the robot widget SHALL use a camera without perspective, starting from the robot's front right, a little above it. Dragging MUST orbit around the robot, including below the floor, right-dragging MUST pan, and scrolling or pinching MUST zoom, from 4× farther out to 16× closer than the default view. A Reset view button beside the View control and double-clicking SHALL reset the camera, animating unless the system reduces motion. The camera MUST NOT be saved with the dashboard.

#### Scenario: Pan with the right mouse button

- **WHEN** the user right-drags the scene
- **THEN** the view pans, with a move cursor while dragging
- **AND** the widget's context menu doesn't open

#### Scenario: Reset by double-clicking

- **GIVEN** the user has orbited the camera
- **WHEN** the user double-clicks the widget
- **THEN** the camera goes back to the robot's front right

### Requirement: 3D pan limit

Panning with any input MUST keep the camera's orbit target within 2.25 m of its default position, at any zoom level.

#### Scenario: Pan beyond the limit

- **WHEN** the user right-drags or holds a pan key to move beyond the limit
- **THEN** the target stops at the limit without changing the camera's angle or zoom

### Requirement: Faster 3D camera with Shift

Holding Shift SHALL make the robot widget's 3D camera zoom and pan twice as fast, including when scrolling a mouse wheel that the browser scrolls sideways while Shift is held.

#### Scenario: Zoom faster with Shift

- **WHEN** the user holds Shift and scrolls over the scene
- **THEN** the camera zooms twice as fast as scrolling without Shift

### Requirement: View cube

In 3D, the robot widget SHALL show a view cube in its top-right corner that turns with the camera and labels the robot's Front, Back, Left, Right, Top, and Bottom, with thin lines between each face's center and its edges and corners. Clicking a face, edge, or corner MUST turn the camera to look from that direction, keeping its zoom and what it's centered on, animating unless the system reduces motion.

#### Scenario: Top view

- **WHEN** the user clicks the view cube's Top face
- **THEN** the robot is shown from directly above, with its front pointing down

#### Scenario: Corner

- **WHEN** the user clicks the view cube's corner between Front, Left, and Top
- **THEN** the robot is shown from its front left, above it

### Requirement: View cube size

The view cube SHALL shrink with the 3D view's shorter side so it doesn't cover much of the robot in small widgets, but MUST stay large enough for its labels to be readable, and the legend MUST stay clear of it at every size.

#### Scenario: Phone

- **WHEN** a robot widget fills a phone's screen
- **THEN** the view cube is smaller than in a large widget on a desktop

### Requirement: 3D keyboard controls

While a robot widget in 3D is focused, holding the arrow keys SHALL orbit the camera, W and S MUST zoom in and out, A and D MUST pan sideways, and Q and E MUST lower and raise the view, moving smoothly until the key is released. Holding Shift MUST zoom and pan twice as fast, without changing how fast the arrow keys orbit. The camera MUST NOT jump to catch up after a stalled frame.

#### Scenario: Zoom with the keyboard

- **GIVEN** a focused robot widget in 3D
- **WHEN** the user holds W
- **THEN** the camera zooms in until it's released

### Requirement: 3D mechanisms

In 3D, the robot widget SHALL draw every `Mechanism2d` entry that isn't hidden, each ligament as a box as long as the ligament and 1 cm thick per unit of weight, in its logged color. Mechanism backgrounds MUST NOT be drawn in 3D.

#### Scenario: Several mechanisms

- **GIVEN** a robot widget in 3D bound to `/Robot/Arm/Mechanism` and `/Robot/Elevator/Mechanism`
- **THEN** both mechanisms are drawn on the robot

### Requirement: Mechanism planes

In 3D, the center of a mechanism canvas's bottom edge SHALL be at the robot's origin, on a plane picked by the entry's role in the legend: XZ plane (seen from the robot's right), the inferred role, YZ plane (seen from the robot's front), or XY plane (the floor, seen from above with the robot's front up). The legend MUST NOT show planes in 2D.

#### Scenario: XZ plane

- **GIVEN** a `Mechanism2d` 2 wide, with a root at (1, 0) and a ligament on it 0.5 long at 90°
- **THEN** the ligament is drawn as a box from the robot's origin straight up to 0.5 m

#### Scenario: YZ plane

- **GIVEN** the same mechanism on the YZ plane, and its ligament at 0°
- **THEN** the ligament is drawn along the floor from the robot's origin toward its left

### Requirement: Robot

The robot widget SHALL have a Robot option, whose default is "Swerve drivebase": a 0.9 m square frame with bumpers and four swerve modules, drawn without a model. Its other choices SHALL be the robots of the projects added on the device, shared by every widget and dashboard. The option's menu MUST offer "Add project…", "Edit robot…" ([Robot editor](../robot-editor/spec.md)), and "Remove project" to remove the picked robot's project with all its robots. Robots MUST only be drawn in 3D.

#### Scenario: Default robot

- **GIVEN** a robot widget in 3D, with no robot picked
- **THEN** the swerve drivebase is drawn

#### Scenario: Add a project

- **WHEN** the user picks "Add project…" from the Robot option and chooses a robot project
- **THEN** the project's robots are added to the Robot option's choices, and its first robot is picked

#### Scenario: Robot not added on this device

- **GIVEN** a shared dashboard with a robot widget showing the robot "581 2026"
- **WHEN** a teammate who hasn't added that robot's project opens it
- **THEN** the swerve drivebase is drawn, with a note that "581 2026" isn't added on this device

### Requirement: Cloud robots

The Robot option SHALL also offer the robots of the team's [Cloud robot projects](../cloud-robot-projects/spec.md), with a cloud icon.

#### Scenario: Pick a Cloud robot

- **GIVEN** a member of a team with a Cloud project with "581 2026", who hasn't added its project on the device
- **WHEN** they open a robot widget's Robot option
- **THEN** "581 2026" is offered with a cloud icon

### Requirement: Last picked robot

A new robot widget SHALL start with the robot picked last on the device, from a Robot option, a field robot's legend row or Robot model menu, or adding a project, saved in the widget so others see the same robot. Before a robot is picked, or after that robot's project is removed, it MUST start with the swerve drivebase.

#### Scenario: Last picked robot

- **GIVEN** the user picked the robot "581 2026" in a robot widget
- **WHEN** they add a robot widget to another dashboard
- **THEN** it shows "581 2026"

### Requirement: Robot projects

A robot project SHALL have a root `doglog.jsonc` or `doglog.json`, preferring `doglog.jsonc`. Both MUST allow comments and trailing commas and have a published JSON schema for editor validation. When Studio can keep folder access, it MUST read files in place and [refresh them](#requirement-refresh-robot-projects). Saving in the Robot editor MUST immediately reload the robot in every widget showing it.

#### Scenario: Robot code repository

- **GIVEN** a robot project with `doglog.jsonc` next to `build.gradle`, and models in a `cad` folder
- **WHEN** the user adds the project
- **THEN** its robot is drawn using the models in `cad`

#### Scenario: Save in the Robot editor

- **GIVEN** a dashboard with a robot widget showing "581 2026"
- **WHEN** the user moves the arm's pivot in the Robot editor and saves
- **THEN** the robot widget draws the arm at its new pivot

### Requirement: Refresh robot projects

When its window is focused, Studio SHALL read the projects added from folders it can read in place again, listing the robots in their configs now and reloading only robots whose config or models changed. A folder that can't be read, or whose config isn't valid, MUST keep its robots.

#### Scenario: Add a robot to the config

- **GIVEN** an added project with the robot "581 2026"
- **WHEN** the user adds the robot "581 Practice" to its `doglog.jsonc` in another app and returns to Studio
- **THEN** the Robot option's choices include both robots

#### Scenario: Export a model again

- **GIVEN** a robot widget showing a project's robot
- **WHEN** the user replaces the robot's `.glb` file and returns to Studio
- **THEN** the widget draws the new model
- **AND** robots whose files didn't change aren't loaded again

#### Scenario: Return with an unfinished config

- **GIVEN** a robot widget showing a project's robot
- **WHEN** the user returns to Studio while the project's `doglog.jsonc` isn't valid
- **THEN** the widget still draws the robot

#### Scenario: Name another project uses

- **GIVEN** added projects with the robots "Comp" and "Practice"
- **WHEN** the user adds a robot named "Practice" to the first project's config and returns to Studio
- **THEN** "Practice" is still the second project's robot

### Requirement: Refresh robots command

The Robot option's menu SHALL offer "Refresh robots" when a project was added from a folder Studio can read in place, to [refresh the projects](#requirement-refresh-robot-projects) and reload all their robots, even ones that didn't change. It MUST say when it's done, or why a folder couldn't be read, offering to allow access again when the web app lost it.

#### Scenario: Refresh with an invalid config

- **GIVEN** an added project whose `doglog.jsonc` isn't valid
- **WHEN** the user picks "Refresh robots"
- **THEN** a message names the folder and says what's wrong with its config

### Requirement: Pick a robot project's folder

Adding a robot project SHALL ask for its folder, and MUST say so, since browsers don't give access to a chosen file's folder.

#### Scenario: Add from Settings

- **WHEN** the user presses Add project in Settings
- **THEN** a folder picker opens, and the Add a project row says to choose the project's folder

### Requirement: Several robots in a project

A project's robots SHALL be read from the `robots` array, and each robot MUST have a different name. Adding a project again MUST replace the robots it added before.

#### Scenario: Competition and practice robots

- **GIVEN** a `doglog.jsonc` with a competition robot and a practice robot
- **WHEN** the user adds the project
- **THEN** both robots are added to the Robot option's choices

### Requirement: Drop robot projects

Dropping a robot project's folder anywhere on the app window SHALL add it as "Add project…" does, and MUST say which robots were added. When only its `doglog.jsonc` or `doglog.json` file is dropped, the desktop app MUST add the file's folder, showing that dropping it adds a robot project while it's dragged, and the web app MUST say to drop the project's folder instead.

#### Scenario: Drop a config file on desktop

- **GIVEN** the desktop app
- **WHEN** the user drops a robot project's `doglog.jsonc` on the window
- **THEN** the project's robots are added, and a message names them

#### Scenario: Drop a config file on the web

- **GIVEN** the web app
- **WHEN** the user drops a robot project's `doglog.jsonc` on the window
- **THEN** nothing is added, and a message says to drop the robot project's folder instead

### Requirement: Dropped folders

A dropped folder with a `doglog.jsonc` or `doglog.json`, or an AdvantageScope robot's `config.json` and `model.glb`, SHALL be added as a robot project instead of opening logs in it. A dropped folder that has no logs and isn't a robot project MUST offer to [set up a robot from CAD](#requirement-set-up-a-robot-from-cad) when it has `.glb` files, and say so otherwise instead of doing nothing.

#### Scenario: Drop a folder that isn't a project

- **WHEN** the user drops a folder with no logs, `doglog.jsonc`, `doglog.json`, AdvantageScope robot files, or `.glb` files on the window
- **THEN** nothing is added, and a message says the folder has no logs and isn't a robot project

### Requirement: Create a config from AdvantageScope robots

When an added or dropped folder has no `doglog.jsonc`, `doglog.json`, or `config.json`, but has AdvantageScope robot folders (`Robot_` folders with a `config.json`) in it or in its folders, Studio SHALL offer to create a `doglog.jsonc` that draws them as AdvantageScope does, then add the project. It MUST NOT replace an existing `doglog.jsonc`.

#### Scenario: Robot code with AdvantageScope assets

- **GIVEN** robot code with `ascope_assets/Robot_2026/config.json` and no `doglog.jsonc`
- **WHEN** the user adds the robot code's folder and accepts the offer
- **THEN** `doglog.jsonc` is created in the robot code with the robot "2026" using `ascope_assets/Robot_2026/model.glb`
- **AND** the project is added with that robot

### Requirement: Starter robot config

When an added or dropped folder has no `doglog.jsonc`, `doglog.json`, `config.json`, or AdvantageScope robot folders, but has a `build.gradle`, Studio SHALL offer to create a `doglog.jsonc` with one robot named after the folder and without a model, then add the project, so robot code without CAD yet, ex. at the start of a season, has a config. The robot MUST be drawn as a swerve drivebase until it has a model.

#### Scenario: Robot code at kickoff

- **GIVEN** robot code named `2027-robot` with a `build.gradle` and no robot config or CAD
- **WHEN** the user adds its folder and accepts the offer
- **THEN** `doglog.jsonc` is created with the robot "2027-robot", and the project is added with it

### Requirement: Set up a robot from CAD

When an added or dropped folder has no `doglog.jsonc`, `doglog.json`, `config.json`, or AdvantageScope robot folders, but has `.glb` files in it or in its folders, Studio SHALL offer to set up a robot from them. Accepting MUST open the [Robot editor](../robot-editor/spec.md) with a new robot using the model, after asking which model when there are several. Saving MUST create `doglog.jsonc` and add the project; leaving without saving MUST add nothing.

#### Scenario: Straight CAD export

- **GIVEN** robot code with `cad/robot.glb` and no robot config
- **WHEN** the user adds the robot code's folder and accepts the offer
- **THEN** the Robot editor opens with a new robot using `cad/robot.glb`
- **WHEN** the user names the robot "581 2026" and saves
- **THEN** `doglog.jsonc` is created in the robot code, and the project is added with "581 2026"

### Requirement: Robot projects on the web

The web app SHALL use folder handles when available and offer to restore lost access. When a browser only provides files, Studio MUST import a browser copy of configs and models with relative paths, label it in Settings, save config edits and new configs there, and offer config downloads. The original folder MUST stay unchanged. If folder selection is unavailable, Studio MUST explain why.

#### Scenario: Import a robot code folder

- **GIVEN** a browser that can select folders but cannot keep access to them
- **WHEN** the user selects or drops a project with two robots and a model in a subfolder
- **THEN** both robots and the model remain available after reopening Studio
- **WHEN** the user adds the same folder again with one of those robots removed
- **THEN** Studio replaces the copy, asking first if the user saved edits in the browser

#### Scenario: Reopened web app

- **GIVEN** a robot widget showing a robot project in the web app
- **WHEN** the user reopens the web app and the browser hasn't kept access to the project's folder
- **THEN** the swerve drivebase is drawn, with a note and an "Allow access" button
- **WHEN** the user presses it and allows access
- **THEN** the project's robot is drawn

### Requirement: Invalid robot projects

A robot project whose files aren't valid SHALL NOT be drawn, and the widget MUST say which file and key are wrong instead, drawing the swerve drivebase.

#### Scenario: Folder without a config

- **GIVEN** Studio can keep access to the folder
- **WHEN** the user picks "Add project…" and chooses a folder without `doglog.jsonc`, `doglog.json`, an AdvantageScope robot's `config.json`, or `.glb` files
- **THEN** nothing is added, and a message says the folder doesn't have a `doglog.jsonc`, with a "Try again" button
- **WHEN** the user creates a `doglog.jsonc` in the folder and presses "Try again"
- **THEN** the project is added without choosing its folder again

#### Scenario: Unknown key

- **GIVEN** a `doglog.jsonc` whose first robot has a `colour` key
- **THEN** the widget says `robots.0.colour` in `doglog.jsonc` isn't a known key
- **AND** the swerve drivebase is drawn

### Requirement: Robot config

Each of a project's robots SHALL have a `name`, an optional glTF binary `model` of the robot, drawing the swerve drivebase without one, an optional `mount`, optional `parts` by name, and optional `dimensions`. Model paths MUST be relative to the project's folder. `mount` MUST move every model from the CAD's coordinates into the robot's. Each of its `parts` follows the [part config](#requirement-part-config).

```jsonc
{
	"$schema": "https://doglog.studio/doglog.schema.json",
	"robots": [
		{
			"name": "581 2026",
			"model": "cad/robot.glb",
			"mount": { "z": 0.05, "roll": 90 },
			"parts": {
				"Elevator": {
					"nodes": [{ "name": "Main Assembly", "nodes": [{ "name": "Elevator <1>", "id": ["MwpvYCXyM1r6B45i/"] }] }],
					"entry": "/Robot/Elevator/HeightMeters",
					"axis": "z",
					"origin": { "x": 0.1, "z": 0.2 },
					"min": 0,
					"max": 1.1,
				},
				"Arm": {
					"nodes": [
						{ "name": "Main Assembly", "nodes": [{ "name": "Elevator <1>", "nodes": [{ "name": "Arm <1>" }] }] },
					],
					"entry": "/Robot/Arm/AngleDegrees",
					"axis": "pitch",
					// The arm's angle where the CAD placed it
					"rest": -90,
					"parent": "Elevator",
					"origin": { "x": 0.1, "z": 0.9 },
				},
				"Intake": {
					"nodes": [{ "name": "Main Assembly", "nodes": [{ "name": "Four Bar Intake <1>" }] }],
					// A four-bar doesn't move on one axis, so the code logs where its pivot is
					"entry": "/Robot/Intake/Pose",
					"origin": { "x": 0.35, "z": 0.15 },
				},
			},
		},
	],
}
```

#### Scenario: CAD placement

- **GIVEN** a robot with an arm part, and no pose for it
- **THEN** the arm is drawn where the CAD placed it

### Requirement: Part config

Each part SHALL be named by its key in `parts`, which `parent` refers to, and SHALL have exactly one of `nodes`, [nodes of the robot's model](#requirement-part-nodes), or `model`, a model of its own. It SHALL have an `origin`, its pivot's pose in the robot's coordinates where the CAD placed it, and MAY have an `entry`, an [`axis`](#requirement-part-axis), a `parent`, and [limits](#requirement-part-limits), `min` and `max`. The robot's body SHALL be the nodes of its model that no part claims.

#### Scenario: Part that rides on itself

- **GIVEN** a robot whose part `Arm` rides on `Wrist`, which rides on `Arm`
- **THEN** the robot project is invalid, and says `robots.0.parts.Arm.parent` in `doglog.jsonc` makes a cycle

### Requirement: Part nodes

A part's `nodes` SHALL be a tree from the model's root down to the nodes it claims. Each entry SHALL have a node's `name` as the file writes it, MAY have `id`, the CAD instance IDs the file records for it that the node above it lacks, and MAY have `nodes` inside it. An entry without `nodes` is claimed, with everything inside it except nodes another part claims. Nodes MUST be found by IDs when the model records them, and by names otherwise. The same node MUST NOT be claimed twice.

#### Scenario: Renamed subassembly

- **GIVEN** a part claiming `Intake <1>` by its name and ID
- **WHEN** the team renames the subassembly `Intake V2 <1>` and exports the model again
- **THEN** the part still draws the intake

#### Scenario: Wrist inside the arm

- **GIVEN** a part "Arm" claiming `Arm <1>`, and a part "Wrist" claiming `Wrist <1>` inside it
- **THEN** the wrist is drawn with the part "Wrist", not with "Arm"

#### Scenario: Same node twice

- **GIVEN** two parts claiming `Arm <1>`
- **THEN** the robot project is invalid, and says the second part's `nodes` in `doglog.jsonc` claims a node "Arm" already claims

### Requirement: Excluded nodes

A part with `nodes` MAY have `exclude`, nodes inside its nodes that it doesn't move, referred to like [its nodes](#requirement-part-nodes). An excluded node, with everything inside it, MUST move with what holds the part instead: the part claiming a node above the part's nodes, or the robot's body. Excluding a node MUST NOT change it when it's claimed, or inside nodes another part claims within the part's.

#### Scenario: Deploy plates left on the robot

- **GIVEN** a part "Intake" claiming `Intake <1>` and excluding `Deploy <1>` inside it
- **THEN** the deploy plates stay on the robot's body while the intake moves

#### Scenario: Camera left on the arm

- **GIVEN** a part "Wrist" inside "Arm"'s nodes, excluding `Camera <1>` inside its nodes
- **THEN** the camera moves with the arm, not the wrist

#### Scenario: Exclude without nodes

- **GIVEN** a part with `exclude` and a `model` instead of `nodes`
- **THEN** the robot project is invalid, and says the part needs `nodes` to exclude from

### Requirement: Nodes missing from a model

A part node that isn't in the model, or whose `path` matches more than one node, SHALL NOT make the project invalid. The robot MUST be drawn without that node, and robot widgets, field widgets, and the [Robot editor](../robot-editor/spec.md) MUST say which part's node is missing, ex. "Intake's node `Intake <1>` isn't in `cad/robot.glb`".

#### Scenario: Deleted subassembly

- **GIVEN** a robot whose part "Intake" claims `Intake <1>`, which isn't in a new export of the model
- **THEN** the rest of the robot is drawn, with a note that Intake's node `Intake <1>` isn't in `cad/robot.glb`

### Requirement: Robot dimensions

A robot config SHALL describe the robot's footprint including its bumpers in an optional `dimensions`, in meters: a number for a square robot, or a `length` from back to front (along X) and a `width` from right to left (along Y). Each MUST be more than 0. Robots without `dimensions`, AdvantageScope robots, and the swerve drivebase SHALL be 0.9 m square. Robots on the field in 2D, the swerve widget's chassis, and the swerve drivebase MUST be drawn at these dimensions.

```jsonc
"dimensions": { "length": 0.85, "width": 0.75 },
```

#### Scenario: Robot without a model

- **GIVEN** a robot with `"dimensions": { "length": 1.1, "width": 0.7 }` and no `model`
- **THEN** robot widgets draw the swerve drivebase 1.1 m long and 0.7 m wide

#### Scenario: Missing width

- **GIVEN** a robot with `"dimensions": { "length": 0.9 }`
- **THEN** the robot project is invalid, and says `robots.0.dimensions` in `doglog.jsonc` must be meters above 0, or a length and width in meters above 0

### Requirement: Device names

A robot config SHALL name the robot's CAN devices for HOOT logs in an optional `devices`, by CAN bus, then by ID from 0 to 62 or model and ID as HOOT logs name them. A bus MUST NOT mix a bare and model-qualified key for the same ID. A name MAY have `/` to group devices. Each of a robot's devices MUST have a different name, and a name MUST NOT be a group of another, ex. `Shooter` beside `Shooter/Left`.

```jsonc
"devices": {
	"rio": { "TalonFX-11": "Shooter/Left", "TalonFX-12": "Shooter/Right", "CANcoder-11": "Shooter/Encoder" },
	"drive": { "Pigeon2-0": "Gyro" },
}
```

#### Scenario: Same name twice

- **GIVEN** a robot that names `TalonFX-11` and `TalonFX-12` on `rio` both `Shooter`
- **THEN** the robot project is invalid, and says `robots.0.devices` in `doglog.jsonc` names two devices `Shooter`

#### Scenario: Robot without a model

- **GIVEN** a robot with a `name` and `devices`, and no `model`
- **THEN** the project can be added, and robot widgets draw the swerve drivebase for it

### Requirement: Compressed models

The 3D widgets SHALL accept glTF binary models with Draco or Meshopt geometry compression and KTX2/Basis Universal textures. The app MUST bundle the decoders for offline use.

#### Scenario: Compressed robot project

- **GIVEN** a robot project whose body and parts use different compression formats
- **WHEN** the user selects the project in a 3D widget while offline
- **THEN** the widget draws the body and parts, including their textures

### Requirement: Flush CAD faces

Where faces of a robot's models overlap in the same plane, the robot widget SHALL draw the smaller part's face, and it MUST NOT flicker between them as the camera moves. Faces behind others MUST NOT show through.

#### Scenario: Insert in a plate

- **GIVEN** a robot whose CAD has an insert flush with the face of a plate
- **WHEN** the user orbits the camera
- **THEN** the insert's face is drawn over the plate's without flickering

#### Scenario: See-through panel

- **GIVEN** a robot whose CAD has a translucent polycarbonate panel mounted flush to a plate
- **THEN** the plate is drawn through the panel without streaks

### Requirement: Transforms in robot configs

Transforms in robot configs (`mount` and `origin`) SHALL be written as `x`, `y`, and `z` in meters and `roll`, `pitch`, and `yaw` in degrees, each 0 when left out. Rotations MUST mean the same as WPILib's `Rotation3d` with the same roll, pitch, and yaw.

#### Scenario: Yaw

- **GIVEN** a robot whose `mount` has a `yaw` of 90
- **THEN** the front of the CAD model faces the robot's left

### Requirement: Part axis

A part with an `axis` SHALL be moved by a number: `x`, `y`, or `z` slides its pivot that far along that axis of its pivot frame, and `roll`, `pitch`, or `yaw` turns it that far around it. `rest`, default 0, is the value where the CAD placed the part, which MUST move by the value minus `rest`, times its [ratio](#requirement-part-ratio). A part without `axis` SHALL be moved by a `Pose3d` placing its pivot, for mechanisms that don't move on one axis, ex. a four-bar.

#### Scenario: Raise the hood

- **GIVEN** a part "Hood" with `"axis": "pitch"`, `"unit": "degrees"`, and `"rest": 10`
- **WHEN** its entry is 25
- **THEN** the hood is drawn turned 15° around its pivot's Y axis from where the CAD placed it

#### Scenario: Deploy at an angle

- **GIVEN** a part "Intake" with `"axis": "x"`, whose `origin` is pitched 6.55°
- **WHEN** its entry is 0.2 m
- **THEN** the intake is drawn 0.2 m out from where the CAD placed it, along the pivot's tilted X axis

#### Scenario: Four-bar

- **GIVEN** a part "Intake" without `axis`, whose entry is a `Pose3d`
- **THEN** the pose places the intake's pivot, as in [part roles](#requirement-part-roles)

### Requirement: Part ratio

A part with an [`axis`](#requirement-part-axis) MAY have a `ratio`, default 1, that multiplies its move from `rest`, so several parts can follow one entry, ex. the stages of a cascade elevator. A negative `ratio` MUST move the part the other way, and a `ratio` of 0 MUST be invalid. `rest` and [limits on the axis](#requirement-limits-on-an-axis) MUST be in the entry's values, before the ratio.

#### Scenario: Cascade elevator

- **GIVEN** parts "Stage" and "Carriage", riding on "Stage", each with `"axis": "z"`, `"ratio": 0.5`, and the entry `/Elevator/HeightMeters`
- **WHEN** the entry is 1
- **THEN** the stage is drawn 0.5 m up from where the CAD placed it, and the carriage 1 m up

### Requirement: Part axis units

A part's number SHALL be read in its `unit` when it has one: `degrees`, `radians`, or `rotations` for an angle axis, and `meters` or `inches` for a length axis. Otherwise it MUST be read in the entry's [unit](../entry-units/spec.md), as angles or lengths are elsewhere, with lengths in meters when the entry doesn't say. A part with an angle axis MAY also be moved by a `Rotation2d` entry. `rest` and [limits on the axis](#requirement-limits-on-an-axis) MUST be in the same unit as its number.

#### Scenario: Inches in the name

- **GIVEN** a part with `"axis": "x"` and the entry `/Intake/DeployLengthInches`, without unit metadata
- **WHEN** the entry is 8
- **THEN** the part slides 0.2032 m

#### Scenario: Stow an intake that's out in the CAD

- **GIVEN** a part with `"axis": "x"`, `"unit": "inches"`, `"rest": 11.8`, `"min": 0`, and `"max": 11.8`
- **WHEN** its entry is 0
- **THEN** the part is drawn 0.2997 m back from where the CAD placed it

### Requirement: Part roles

Single `Pose3d` entries SHALL offer a role for each of the robot's parts, ex. "Intake part", which moves that part: the pose MUST place the part's pivot, in the robot's coordinates, or in its [parent's](#requirement-parent-parts). A bound `Pose3d` entry MUST infer the role of the part whose `entry` it is, and otherwise infers "No part" and MUST be marked "Unused" in the legend. When several bindings move the same part, the first that isn't hidden MUST be used, and the others marked "Unused".

#### Scenario: Raise the arm

- **GIVEN** a robot whose part "Arm" has its `origin` at (0.1, 0, 0.9)
- **AND** `/Robot/Arm/Pose` bound as "Arm part", at (0.1, 0, 0.9) with a pitch of -30°
- **THEN** the arm is drawn rotated 30° up around its pivot

### Requirement: Part axis roles

Number entries, and `Rotation2d` entries for parts with an angle axis, SHALL offer a role for each part with an [`axis`](#requirement-part-axis), ex. "Hood part", which moves the part along its axis. A bound number entry MUST infer the role of the part whose `entry` it is. `Pose3d` entries MUST still offer roles for parts with an `axis`, placing the pivot instead, as [part roles](#requirement-part-roles) do.

#### Scenario: Hood angle

- **GIVEN** a robot whose part "Hood" has `"axis": "pitch"` and the entry `/Robot/Hood/AngleDegrees`
- **WHEN** the user picks the robot in a robot widget
- **THEN** `/Robot/Hood/AngleDegrees` is listed in the legend as "Hood part", and turns the hood

### Requirement: Parts from robot configs

A robot widget SHALL list each of its robot's parts with an `entry` in the legend, bound to that entry in the part's role from the widget's source. The dashboard MUST only save what the user changes about these bindings, ex. hiding or removing one, or picking another entry, part, or source for it, so parts added to the robot later are listed in widgets already showing it. Part entries that aren't in the source MUST show [missing data](../widgets/spec.md#requirement-missing-data).

#### Scenario: Pick a robot

- **GIVEN** a robot whose part "Intake" has the entry `/Robot/Intake/Pose`
- **WHEN** the user picks the robot in a robot widget
- **THEN** `/Robot/Intake/Pose` is listed in the legend as "Intake part", and moves the intake

#### Scenario: New part

- **GIVEN** a dashboard with a robot widget showing "581 2026"
- **WHEN** the user adds the part "Climber" with the entry `/Robot/Climber/Pose` in the Robot editor and saves
- **THEN** `/Robot/Climber/Pose` is listed in the robot widget's legend as "Climber part"

### Requirement: Remove part bindings

Removing a binding listed from the robot's config SHALL keep it removed from that widget, also after the robot's config changes, and the legend menu's Entries list MUST list the robot's removed bindings unchecked, to restore them.

#### Scenario: Remove a part's binding

- **GIVEN** a robot widget listing `/Robot/Intake/Pose` from its robot's config
- **WHEN** the user removes it from the legend
- **THEN** the intake is drawn where the CAD placed it, also after the dashboard is opened again
- **WHEN** the user checks it in the legend menu's Entries list
- **THEN** `/Robot/Intake/Pose` is listed again

### Requirement: Change a widget's robot

When a widget's robot changes, the bindings from the old robot's config SHALL be replaced by the new robot's, except bindings the user changed, which MUST be kept. A binding whose part the new robot doesn't have MUST be marked "No such part" in the legend.

#### Scenario: Practice robot without a climber

- **GIVEN** a robot widget showing "581 2026", whose `/Robot/Climber/Pose` binding the user hid
- **WHEN** the user picks "581 2026 Practice", which has no part "Climber"
- **THEN** the competition robot's other part bindings are replaced by the practice robot's
- **AND** `/Robot/Climber/Pose` is kept, marked "No such part"

### Requirement: Parent parts

A part with a `parent` SHALL be placed relative to its parent: its pose MUST place its pivot in its parent's pivot frame, as `Pose3d.relativeTo()` of the two robot-relative poses gives. A part with an `axis` MUST move along it from where the CAD placed it relative to its parent, and a part without a pose MUST move with its parent, staying there. Parents MAY have parents, and a `parent` that isn't one of the robot's parts or that makes a cycle MUST make the project invalid.

#### Scenario: Wrist on a raised arm

- **GIVEN** a part "Wrist" whose parent is "Arm"
- **AND** the arm's pose raises it 30°, and the wrist's pose is its pivot at the CAD's placement relative to the arm, with a pitch of -10°
- **THEN** the wrist is drawn at the end of the raised arm, rotated 10° more

#### Scenario: Wrist without a pose

- **GIVEN** a part "Wrist" whose parent is "Arm", without a pose
- **WHEN** the arm raises 30°
- **THEN** the wrist raises with it, keeping its CAD placement relative to the arm

#### Scenario: Cycle

- **GIVEN** a part "Arm" whose parent is "Wrist", and a part "Wrist" whose parent is "Arm"
- **THEN** the robot project is invalid, and says `robots.0.parts.0.parent` in `doglog.jsonc` makes a cycle

### Requirement: Robot parts by index

The first `Pose3d[]` entry that isn't hidden SHALL move the robot's parts that don't have a pose from a part role: the pose at each index MUST place the pivot of the part at the same place in `parts`, as AdvantageScope's component poses do. Parts without a pose MUST be drawn where the CAD placed them, and poses without a part MUST be ignored. The legend MUST mark the widget's other `Pose3d[]` entries "Unused".

#### Scenario: Component poses

- **GIVEN** a robot whose second part is an arm with its `origin` at (0.1, 0, 0.9), without an `entry`
- **AND** a `Pose3d[]` entry whose second pose is at (0.1, 0, 0.9) with a pitch of -30°
- **THEN** the arm is drawn rotated 30° up around its pivot

#### Scenario: Entry missing from the log

- **GIVEN** a robot whose second part has the entry `/Robot/Arm/Pose`, which isn't in the log
- **AND** a `Pose3d[]` entry with two poses
- **THEN** the arm is placed by the second pose

#### Scenario: Too few poses

- **GIVEN** a robot with two parts without entries, and a `Pose3d[]` entry with one pose
- **THEN** the second part is drawn where the CAD placed it

### Requirement: Part limits

A part MAY specify `min`, `max`, or both for its logged pivot. Each limit gives any of `x`, `y`, and `z` in meters, and `roll`, `pitch`, and `yaw` in degrees, as in [transforms](#requirement-transforms-in-robot-configs), in the robot's coordinates, or in its parent's pivot frame for a part with a `parent`. An omitted axis is unbounded on that side. When both limits specify an axis, `min` MUST be strictly less than `max`, and for an angle at most 360° less, even outside -180° to 180°.

#### Scenario: Equal limits

- **GIVEN** a part with `"min": { "z": 0.2 }` and `"max": { "z": 0.2 }`
- **THEN** the project is invalid and the error identifies the part's `min.z`

#### Scenario: Turret past 180°

- **GIVEN** a turret with `"min": { "yaw": -270 }` and `"max": { "yaw": -90 }`
- **THEN** the project is valid, and the turret turns between those angles

### Requirement: Limits on an axis

A part with an [`axis`](#requirement-part-axis) SHALL give `min` and `max` as numbers on that axis, in its [unit](#requirement-part-axis-units), limiting its value, not its value minus `rest`. They follow the rules of [part limits](#requirement-part-limits) for that axis, with angle limits at most a turn apart only checked when the part gives its `unit`. A part with an `axis` MUST NOT give limits as transforms, and one without MUST NOT give them as numbers.

#### Scenario: Hood stops

- **GIVEN** a part "Hood" with `"axis": "pitch"`, `"unit": "degrees"`, `"rest": 10`, `"min": 10`, and `"max": 40`
- **WHEN** its entry is 50
- **THEN** the hood is drawn turned 30° from where the CAD placed it

### Requirement: Draw parts within their limits

The robot and field 3D views SHALL clamp each logged pivot or value to its part's limits before placing the part, leaving the logged value unchanged. A logged angle MUST be turned by whole turns to the nearest it can be to its limits before it's clamped, and a part without angle limits MUST keep its logged rotation. A part without a logged pose MUST retain its CAD placement.

#### Scenario: Turret past its hard stop

- **GIVEN** a turret part with `"min": { "yaw": -270 }` and `"max": { "yaw": -90 }`
- **WHEN** its logged yaw is 120°, then 10°
- **THEN** the turret is drawn at 120°, the same as -240°, then at -270°, the nearer limit

#### Scenario: Elevator above its upper limit

- **GIVEN** an elevator part with `"max": { "z": 1.3 }`
- **WHEN** its logged pivot is at (0.1, 0, 1.5)
- **THEN** the elevator is drawn with its pivot at (0.1, 0, 1.3) and its logged rotation

### Requirement: AdvantageScope robots

A folder with an AdvantageScope robot `config.json` and no `doglog.jsonc` or `doglog.json` SHALL be accepted as a robot project, and drawn as AdvantageScope draws it, with its `model.glb` as the body and each `model_N.glb` as part N, named "Part N". Its cameras MUST be ignored. A `doglog.jsonc` [created from AdvantageScope robots](#requirement-create-a-config-from-advantagescope-robots) MUST name their parts the same way.

#### Scenario: AdvantageScope robot folder

- **GIVEN** a `Robot_Example` folder with `config.json`, `model.glb`, `model_0.glb`, and `model_1.glb`
- **WHEN** the user adds it as a project
- **THEN** its robot is drawn with two parts, moved by the widget's `Pose3d[]` entry
