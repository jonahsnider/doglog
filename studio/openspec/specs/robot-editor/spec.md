# robot-editor Specification

## Purpose

Define the Robot editor, where teams name CAN devices and optionally configure a robot's model, moving parts and motion entries in the project's `doglog.jsonc`. It writes the [robot config](../widget-robot/spec.md#requirement-robot-config) so teams don't need to split their CAD into separate files or edit transforms by hand.

## Requirements

### Requirement: Change any guess

Every value the Robot editor guesses SHALL be changeable in the editor: the up axis, the front, the drivebase's center, the floor, pivots, parents, and dimensions. A guess MUST NOT be applied again over a value the user changed, except when the user asks for it, ex. with "Center drivebase".

#### Scenario: Off-center drivebase CAD

- **GIVEN** a robot whose CAD has a wheel lower than the others, so its drivebase is centered wrong
- **WHEN** the user moves the mount with the gizmo and saves
- **THEN** the robot keeps the user's mount the next time the editor opens it

### Requirement: Arithmetic in the inspector

Every numeric field in the inspector SHALL evaluate `+`, `-`, `*`, `/`, and parentheses on Enter or when it loses focus. A field with a unit SHALL convert compatible units to its displayed unit. The editor MUST store only the result, respect the field's bounds, and keep the previous value if the expression is invalid. Escape SHALL discard the edit.

#### Scenario: Set a motion ratio

- **WHEN** the user enters `1/3` in Ratio and presses Enter
- **THEN** Ratio keeps showing `1/3` and the editor stores the nearest representable number to one third
- **AND** Ratio shows `1/3` again when the user reopens the saved robot

#### Scenario: Enter a length in inches

- **WHEN** the user enters `12 in + 6 in` in Length (m) and leaves the field
- **THEN** the length is 0.4572 m

### Requirement: Open the editor

The Robot editor SHALL be a page of its own, like Tuning, that MUST NOT be listed with the dashboards or in the sidebar's pages. It SHALL be opened from a robot project's menu in Settings ("Edit robots"), from the robot widget's Robot option menu ("Edit robot…", for the picked robot), from the command palette, and when [setting up a robot from CAD](../widget-robot/spec.md#requirement-set-up-a-robot-from-cad). Robots that aren't in a project MUST NOT be offered for editing.

#### Scenario: Edit from the Robot option

- **GIVEN** a robot widget showing the robot "581 2026"
- **WHEN** the user picks "Edit robot…" from its Robot option
- **THEN** the Robot editor opens with "581 2026"

### Requirement: Cloud robots in the editor

The Robot editor SHALL edit Cloud robots, saving them to their Cloud project, and replace a Cloud robot's model when compressing it, as the cloud-robot-projects spec's [edit Cloud robots](../cloud-robot-projects/spec.md#requirement-edit-cloud-robots) and [models in Cloud projects](../cloud-robot-projects/spec.md#requirement-models-in-cloud-projects) say.

#### Scenario: Edit a Cloud robot

- **GIVEN** a Cloud robot "581 2026"
- **WHEN** a member changes its arm's pivot in the Robot editor and saves
- **THEN** every member's robot widgets draw the arm at its new pivot

### Requirement: Editor on phones

The Robot editor MUST NOT be offered in the phone layout. Opening it there, ex. from a link, MUST say to use a bigger window instead.

#### Scenario: Robot option on a phone

- **GIVEN** the phone layout
- **WHEN** the user opens a robot widget's Robot option
- **THEN** "Edit robot…" isn't offered

### Requirement: Editor layout

The Robot editor's 3D view SHALL fill the editor, with the model's node tree floating over it on one side and an inspector for the robot or the selected nodes floating on the other, so the robot shows through the space they don't use. The entry browser and timeline SHALL be available as on a dashboard. The 3D view MUST use the [robot widget's scene, camera, and view cube](../widget-robot/spec.md#requirement-3d-scene).

#### Scenario: Open the editor

- **WHEN** the user opens the Robot editor
- **THEN** the node tree, the robot, and the robot's settings in the inspector are shown

### Requirement: Narrow windows

The Robot editor SHALL be at least as wide as its node tree and inspector side by side, so they never overlap, and scroll sideways in a window too narrow for it.

#### Scenario: Shrink the window

- **WHEN** the user makes the window narrower than both panels side by side
- **THEN** the panels stay side by side, and the editor scrolls sideways

### Requirement: Show the model while it loads

While the robot's model loads, the 3D view SHALL show it as soon as it's read, under a spinner, until its nodes can be picked.

#### Scenario: Open a large model

- **WHEN** the user opens the Robot editor with a large model
- **THEN** the model is shown with a spinner over it before the node tree and tools are

### Requirement: One robot at a time

The Robot editor SHALL edit one robot of a project at a time, with a picker for the project's robots. It MUST offer "New robot", which asks for its name and optionally its model from the project folder's `.glb` files, and "Delete robot", which asks first and removes the robot when the project is saved. "Delete robot" MUST be unavailable for a project's only robot. A robot's name MUST be different from the project's other robots.

#### Scenario: Practice robot

- **GIVEN** the Robot editor showing "581 2026" in a project with "581 2026 Practice"
- **WHEN** the user picks "581 2026 Practice"
- **THEN** the editor shows the practice robot

### Requirement: Compress a robot model

The Robot actions menu SHALL offer "Compress model" for a robot with a model file. Studio SHALL compress the model locally without blocking the editor and preserve the named nodes, their hierarchy, CAD instance IDs, and exporter information used for colors. It SHALL NOT replace a file or change the robot config. Studio SHALL show the original and compressed sizes, or say why it did not export a copy.

#### Scenario: Follow compression progress

- **WHEN** the user compresses a model
- **THEN** Studio shows the current step as it reads the file, decodes the model, optimizes geometry, or encodes the compressed GLB
- **AND** the outcome replaces the progress message when compression stops

#### Scenario: Compress a CAD model with moving parts

- **GIVEN** a robot whose Intake is assigned by CAD instance ID in `cad/robot.glb`
- **WHEN** the user compresses the model and saves the smaller copy alongside it in the desktop app
- **THEN** `cad/robot_compressed.glb` is available in the editor's model picker, and the same Intake nodes resolve in it
- **AND** the original model and robot config are unchanged

#### Scenario: Export a smaller copy

- **WHEN** compression makes the model smaller
- **THEN** the web app downloads `<model>_compressed.glb` without asking for folder write access
- **AND** the desktop app instead offers Save As with `<model>_compressed.glb` beside the source suggested

### Requirement: What the editor edits

The Robot editor SHALL edit a robot's `name`, `model`, `mount`, `dimensions`, `parts`, and `devices`. It MUST preserve untouched keys, comments and formatting. Values it writes SHALL be formatted like the file's indentation, putting an object or array on one line when it fits in 120 characters. A renamed part MUST keep its place and comments in `parts`.

#### Scenario: Hand-written devices

- **GIVEN** a robot whose `devices` have a comment above them
- **WHEN** the user moves a part's pivot and saves
- **THEN** `devices` and the comment are unchanged in `doglog.jsonc`

#### Scenario: Rename a part

- **GIVEN** a robot whose part "Arm" has a comment after it, and the part "Wrist" rides on it
- **WHEN** the user renames "Arm" to "Shoulder" and saves
- **THEN** "Shoulder" is where "Arm" was with its comment, and "Wrist" rides on "Shoulder"

#### Scenario: Short values on one line

- **GIVEN** a part whose nodes are 120 nodes in one assembly
- **WHEN** the user saves
- **THEN** each node that fits on a line of 120 characters is written on its own line, indented like the file, with trailing commas in a `doglog.jsonc` but not a `doglog.json`

### Requirement: Orient a new robot's model

When a robot's model is picked, the Robot editor SHALL guess its `mount` once the model loads: up is the axis the model is shortest along, and the front is the first of the four axes left. The inspector SHALL show the guess as "Up", from the model's six axes, with the shortest one labeled, and "Front", from the four that are left, and a new robot MUST be marked to check them. Picking either SHALL guess the `mount` again.

#### Scenario: Z-up CAD export

- **GIVEN** a CAD export with +Z up, its origin at a corner of the frame
- **WHEN** the user picks it as a new robot's model, keeps +Z as up, and picks -Y as the front
- **THEN** the robot is drawn with its front facing +X, centered on the grid, resting on the floor

### Requirement: Center the drivebase

Each guess of a model's `mount` SHALL center the drivebase on the robot's origin in X and Y, and rest the model on the floor. The drivebase MUST be found from the meshes touching the floor, within 1 cm of the model's lowest point, ex. wheels, and centered on the middle of their centers, so mechanisms that stick out, like a deployed intake, don't move the origin.

#### Scenario: Deployed intake

- **GIVEN** a CAD export whose intake is deployed 0.3 m past the front of the frame
- **WHEN** the user picks it as a new robot's model
- **THEN** the robot's origin is centered between its wheels, not on the whole model

### Requirement: Adjust the mount

The inspector SHALL show the robot's `mount` as number fields in the [robot config's units](../widget-robot/spec.md#requirement-transforms-in-robot-configs), with "Center drivebase" to center the drivebase again and "Set on floor", and the inspector for selected nodes SHALL offer "Use as center", which centers the model on them. Each MUST show a check when it wouldn't move the model.

#### Scenario: Type the mount's height

- **WHEN** the user types 0.05 in the `mount` Z field
- **THEN** the whole robot is drawn 0.05 m higher

#### Scenario: Already on the floor

- **GIVEN** the model's lowest point is on the floor, and its drivebase isn't centered
- **THEN** "Set on floor" shows a check, and "Center drivebase" doesn't

### Requirement: Move the model

The Move and Rotate [tools](#requirement-3d-tools) SHALL show a gizmo to move and rotate the model. While no part is selected, the gizmo SHALL be at the robot's origin, and turn the model about it. Their tooltips MUST name what they drag, ex. "Move model", or "Move Intake's pivot" while a part is selected. Dragging the gizmo MUST be one step to undo, and a click on its handles MUST NOT select nodes.

#### Scenario: Raise the robot

- **WHEN** the user picks the Move tool and drags the gizmo's Z arrow up by 0.05 m
- **THEN** the `mount` Z field shows 0.05 more, and the whole robot moves up

### Requirement: Node tree

The node tree SHALL show the model's nodes nested as in the file, by the names in the file, and MUST be searchable by name. Nodes claimed by a part MUST show the part's name, and nodes inside them that aren't claimed by another part MUST show they move with it. Expanded nodes scrolled past MUST stay pinned at the top while their nodes are in view, and a name cut off for space MUST be shown whole on hover.

#### Scenario: Scroll through an assembly

- **GIVEN** "Shooter Assem <1>" expanded with 40 nodes
- **WHEN** the user scrolls to its last nodes
- **THEN** "Shooter Assem <1>" is still shown at the top of the tree

#### Scenario: Search

- **GIVEN** a model with a node "Intake <1>" three levels deep
- **WHEN** the user searches "intake"
- **THEN** the tree shows "Intake <1>" with the nodes above it

### Requirement: Node menu

Right-clicking a node in the tree or 3D view SHALL offer "Make part…", which selects it and focuses the inspector's part name, or to select its part when it's claimed, to add it to a part or remove it from one, "Use as center", "Use as perimeter", and to copy its name. When the node is selected, the menu MUST act on every selected node. Right-clicking the robot MUST select the node a click would, unless it's in the selection. An action that can't be done or is already done MUST be disabled.

#### Scenario: Right-click the bumpers

- **GIVEN** the robot's dimensions were measured from the bumpers' node
- **WHEN** the user right-clicks the bumpers' node
- **THEN** "Use as perimeter" is disabled

### Requirement: Pick nodes in 3D

Clicking the robot in the 3D view SHALL select the top-level node of the clicked surface, and clicking inside the selected node again MUST select the next node down toward the clicked surface. ⌘-clicking (Ctrl-clicking on Windows and Linux) or Shift-clicking MUST add to the selection, in the 3D view and in the node tree. Selecting a node in either MUST select it in the other, scrolling the tree to it. Double-clicking the robot MUST NOT reset the view, only double-clicking the space around it.

#### Scenario: Drill down

- **GIVEN** a model whose "Superstructure <1>" holds "Arm <1>", which holds "Wrist <1>"
- **WHEN** the user clicks the wrist three times
- **THEN** "Superstructure <1>", then "Arm <1>", then "Wrist <1>" are selected

#### Scenario: Turn the view with the view cube

- **GIVEN** the part "Arm" is selected
- **WHEN** the user clicks the view cube's Top face, over the robot
- **THEN** the view turns to look from above, and "Arm" stays selected

### Requirement: 3D tools

The 3D view SHALL offer one row of icon tools, which pick what dragging in it does: Select (V), Box select (B), Move (G), and Rotate (R), with each tool's name and key in its tooltip, and "Preview motion" beside them. The other actions MUST be in the inspector, next to the values they change, so the 3D view stays uncluttered. Select SHALL be picked when the editor opens, and the gizmo MUST only show with Move or Rotate.

#### Scenario: Move a part

- **GIVEN** the part "Intake" is selected
- **WHEN** the user presses G
- **THEN** the Move tool is picked, and the gizmo shows on the intake's pivot

### Requirement: Box select

The Box select [tool](#requirement-3d-tools) SHALL select the largest nodes, at any depth, whose parts a dragged rectangle selects: parts wholly inside it when dragged left to right, or parts it touches any face of when dragged right to left, which draws it dashed. It MUST replace the selection, or add to it while Shift is held. While it's picked, the left button MUST draw boxes instead of orbiting, with a crosshair cursor, and clicking still selects.

#### Scenario: Moving half of a flat intake

- **GIVEN** an intake assembly of 239 loose parts, some fixed to the frame and some sliding
- **WHEN** the user picks Box select and drags a rectangle around the sliding parts
- **THEN** the sliding parts are selected, ready to make into one part

#### Scenario: Box around a whole assembly

- **WHEN** the user drags a rectangle around the whole intake
- **THEN** the intake's assembly is selected, not each node inside it

#### Scenario: Box across a roller

- **WHEN** the user drags a rectangle right to left across the middle of a roller
- **THEN** the roller is selected, though most of it is outside the rectangle

### Requirement: Hover highlight

Once the Robot editor has prepared the model to be pointed at, hovering over the robot in the 3D view SHALL highlight the node a click would select. The editor MUST stay responsive while it prepares, without highlighting until it's ready.

#### Scenario: Large model

- **GIVEN** a robot model with millions of triangles
- **WHEN** the editor opens it
- **THEN** the robot can be orbited and clicked right away, and hovering highlights nodes once it's ready

### Requirement: Create a part

With nodes selected, the inspector SHALL offer "Make part", which needs the part's name, different from the robot's other parts, and creates a part claiming the selected nodes. When every selected node is inside nodes another part claims, the new part's `parent` MUST default to that part. Selecting a part's nodes MUST select the part in the inspector, which offers to add or remove its nodes, and to delete the part from its menu. Making a part MUST switch Box select back to Select.

#### Scenario: Wrist inside the arm

- **GIVEN** a part "Arm" claiming "Arm <1>"
- **WHEN** the user selects "Wrist <1>", inside "Arm <1>", and makes it a part named "Wrist"
- **THEN** "Wrist" is moved by its own entry instead of with the arm's nodes
- **AND** its parent is "Arm"

#### Scenario: Flat assembly

- **GIVEN** an arm made of eight loose parts at the top of the model
- **WHEN** the user Shift-clicks all eight and picks "Make part"
- **THEN** one part claims all eight nodes

### Requirement: Which nodes can be claimed

Parts SHALL [refer to their nodes](../widget-robot/spec.md#requirement-part-nodes) by name and, when the model records them, by ID. The editor MUST write a part's nodes as one tree, leaving out nodes inside another node of the same part, since that node moves them. A node another part claims MUST NOT be claimed again, but a node inside it MAY be. A node with a sibling of the same name and no ID MUST NOT be claimed, and the editor MUST say it can't be told apart from its sibling.

#### Scenario: Repeated part names without IDs

- **GIVEN** a model without IDs whose assembly has two nodes named "Wheel"
- **WHEN** the user selects one of them
- **THEN** "Make part" is unavailable, and the editor says the node can't be told apart from another "Wheel" beside it

### Requirement: Exclude nodes from a part

With nodes selected that move with a part only because they're inside its nodes, the inspector and their menu SHALL offer to [exclude](../widget-robot/spec.md#requirement-excluded-nodes) them from it, and with nodes a part excludes selected, to include them in it again. The node tree MUST say which part excludes a node. A part's inspector MUST say how many nodes it excludes, and offer to include them all again.

#### Scenario: Intake from the whole subassembly

- **GIVEN** a part "Intake" claiming the intake subassembly, which holds the deploy plates bolted to the frame
- **WHEN** the user right-clicks the deploy plates and picks "Exclude from Intake"
- **THEN** the deploy plates stay on the robot when the intake moves

### Requirement: Set a part's pivot

A new part's `origin` SHALL default to the center of its nodes' combined bounds, with no rotation. The inspector SHALL show `origin` as number fields, with "Center on part", which moves the pivot to the center of its nodes, and "Snap to point", which moves the pivot to the next point the user clicks on the robot, keeping its rotation. The Move and Rotate [tools](#requirement-3d-tools) SHALL show a gizmo on the selected part's pivot to move and rotate it.

#### Scenario: Snap the arm's pivot to its shaft

- **GIVEN** the part "Arm" is selected
- **WHEN** the user picks "Snap to point" and clicks the end of the arm's shaft
- **THEN** the arm's `origin` is that point

### Requirement: Reset a part

A part's menu in the inspector SHALL offer to reset it, which sets its `origin`, `parent`, and limits to what [creating it](#requirement-create-a-part) guesses from its nodes, keeping its name, nodes, excluded nodes, `entry`, and [motion](#requirement-part-motion).

#### Scenario: Reset the arm

- **GIVEN** the part "Arm", whose pivot was moved and which has limits
- **WHEN** the user picks "Reset to defaults"
- **THEN** the arm's pivot is at the center of its nodes, and it has no limits

### Requirement: Part entry and parent

The inspector SHALL let the user set a part's `entry` as its "Linked log entry", completing names of entries in the shown source that can [move it](#requirement-part-motion), and accepting a name that isn't in it, ex. an entry the robot code doesn't log yet. Matching entries MUST be listed before the typed name. It SHALL also let the user set the part's `parent` as what it's "Attached to", from the robot's other parts, without making a cycle.

#### Scenario: Complete an entry

- **GIVEN** the part "Intake" is selected, and the shown source has `/Robot/Intake/Pose`
- **WHEN** the user types "intake" in the entry field and presses Enter
- **THEN** the part's `entry` is `/Robot/Intake/Pose`

### Requirement: Robots made from one model

The Robot editor SHALL only edit robots in a project's `doglog.jsonc` (or `doglog.json`) whose parts are picked from the nodes of the robot's one model. Opening a project without one, or a robot with any part that has its own `model`, MUST say why the editor can't edit it instead. Robot widgets MUST still draw those robots. When the project's config can't be read or isn't valid, the editor MUST offer to read it again, or to allow access to the folder when the web app needs it.

#### Scenario: Converted robot

- **GIVEN** a robot converted from a config of separate model files, whose parts each have a `model`
- **WHEN** the user picks it in the Robot editor
- **THEN** the editor says it only edits robots made from one model, and the robot's widgets still draw it

#### Scenario: Fix the config and try again

- **GIVEN** a project whose `doglog.jsonc` has a syntax error
- **WHEN** the user opens one of its robots in the Robot editor
- **THEN** the editor says the config isn't valid, with a "Try again" button
- **WHEN** the user fixes `doglog.jsonc` and presses "Try again"
- **THEN** the editor opens the robot

### Requirement: Measure dimensions

The inspector SHALL show the robot's `dimensions`, and offer "Use as perimeter" for selected nodes, which sets them to the nodes' length and width, ex. the bumpers, or the model's root node for the whole model. The inspector MUST show which node, or the whole model, the dimensions match, and "Use as perimeter" MUST show a check when they already match.

#### Scenario: Measure the bumpers

- **GIVEN** a robot model whose bumpers are 0.86 m long and 0.79 m wide, and whose intake is deployed past them
- **WHEN** the user selects the bumpers' node and picks "Use as perimeter"
- **THEN** `dimensions` is 0.86 long and 0.79 wide

### Requirement: Part motion

The inspector SHALL let the user pick how a part moves: "Turns around X", "Y", or "Z", or "Slides along X", "Y", or "Z" of its pivot, its [`axis`](../widget-robot/spec.md#requirement-part-axis), or "Follows a pose" without one. A new part MUST turn around Y. The selected part's pivot MUST show its axis, as a ring for a turn and an arrow for a slide.

#### Scenario: Tilted deploy

- **GIVEN** the part "Intake" is selected
- **WHEN** the user picks "Slides along X", rotates the pivot 6.55° in pitch with the Rotate tool, and links `/Intake/DeployLengthInches`
- **THEN** the arrow on the pivot points along the deploy, and the unit shows inches, inferred from the entry

#### Scenario: Four-bar intake

- **GIVEN** the part "Intake" is selected
- **WHEN** the user picks "Follows a pose"
- **THEN** the part has no `axis`, and its linked log entry completes `Pose3d` entries

### Requirement: Part unit

With an axis, the inspector SHALL show `rest` as "Value in CAD" next to the part's [unit](../widget-robot/spec.md#requirement-part-axis-units), inferred from the linked entry unless picked, and its limits in that unit. Picking another unit MUST convert `rest` and the limits, so the part stays where it was. It SHALL also show the part's [`ratio`](../widget-robot/spec.md#requirement-part-ratio) as "Ratio", which MUST be kept when the part's axis changes, and left out of the config at 1.

#### Scenario: Switch to inches

- **GIVEN** the part "Intake" slides along X with a value in CAD of 0.3048 m, and limits of 0 m to 0.3048 m
- **WHEN** the user picks inches
- **THEN** its value in CAD is 12 in, and its limits 0 in to 12 in

### Requirement: Set a part's limits

The inspector SHALL show the selected part's [limits](../widget-robot/spec.md#requirement-part-limits) for the axes that have one, as a minimum and a maximum that can each be cleared, and offer to add a limit on another axis, or only on its `axis` when it has one. A new limit MUST start where the CAD placed the part, its `rest` for an axis, with the maximum 0.1 m or 90° past it. The fields MUST NOT accept a minimum that isn't less than the maximum, or angle limits more than a turn apart.

#### Scenario: Limit the hood

- **GIVEN** the part "Hood" is selected, with no limits
- **WHEN** the user adds a limit on pitch
- **THEN** the hood's pitch limits are 0° to 90°, from where the CAD placed it

#### Scenario: Limit a hood that turns

- **GIVEN** the part "Hood" turns around Y in degrees with `"rest": 10`, and has no limits
- **WHEN** the user adds its limits
- **THEN** its `min` is 10 and its `max` is 100

### Requirement: Preview range of motion

The [3D tools](#requirement-3d-tools) SHALL offer "Preview motion" (Space), which moves each part back and forth between its limits over 4 seconds, from its lower limits, on each axis with both limits. Other axes MUST stay where the CAD placed them, and parts ride on their parents. Edits, ex. to limits, MUST NOT stop it. Stopping it, or an edit leaving no part with both limits on an axis, MUST put the parts back. "Preview motion" MUST be unavailable when no part has both limits on an axis.

#### Scenario: Check the hood's pivot

- **GIVEN** the part "Hood" with pitch limits of -34° to -2°
- **WHEN** the user presses Space
- **THEN** the hood swings up and down around its pivot, and back to where the CAD placed it when they press Space again

#### Scenario: Widen a limit while it plays

- **GIVEN** the motion is playing
- **WHEN** the user lowers the hood's lower pitch limit
- **THEN** the hood keeps swinging, now through the wider range

### Requirement: Flattened models

When a robot's model looks flattened, with only one or two nodes holding meshes, the Robot editor SHALL say parts can't be picked from it, and explain how to compress a model without flattening its nodes.

#### Scenario: Over-optimized export

- **WHEN** the user picks a model whose meshes were all merged into one node
- **THEN** the editor says the model has no nodes to pick parts from, and how to export or compress it to keep them

### Requirement: Nodes missing from the model

Parts whose nodes [aren't in the model](../widget-robot/spec.md#requirement-nodes-missing-from-a-model) SHALL be marked in the inspector, which MUST offer to remove them from the part, so its new nodes can be selected and added to it.

#### Scenario: Subassembly inserted again

- **GIVEN** a part "Intake" claiming "Intake <1>", which was deleted and inserted again in the CAD, so a new export has "Intake <2>" with a new ID
- **WHEN** the user opens the Robot editor
- **THEN** "Intake" is marked as missing "Intake <1>", with a button to remove it, after which the user selects "Intake <2>" and adds it to "Intake"

### Requirement: Undo

The Robot editor SHALL undo and redo every change since it was opened, with ⌘Z and ⇧⌘Z (Ctrl+Z and Ctrl+Shift+Z or Ctrl+Y on Windows and Linux), including changes made before saving.

#### Scenario: Undo after saving

- **GIVEN** the user moved a pivot and saved
- **WHEN** the user presses ⌘Z
- **THEN** the pivot moves back, and there are unsaved changes

### Requirement: Save

The Robot editor SHALL save only when the user presses Save or ⌘S (Ctrl+S on Windows and Linux), writing its changes to the project's `doglog.jsonc` or `doglog.json` in place. Save MUST say "Saved" when there's nothing to save. Leaving the editor with unsaved changes MUST ask first. When the file changed since the editor read it, Save MUST ask before replacing those changes. The web app MUST ask to be allowed to change the project's folder when it can't yet.

#### Scenario: Edited outside Studio

- **GIVEN** the Robot editor with unsaved changes
- **AND** the user edited `doglog.jsonc` in a text editor
- **WHEN** the user presses Save
- **THEN** Studio says the file changed and asks whether to replace it

#### Scenario: Leave with unsaved changes

- **GIVEN** the Robot editor with unsaved changes
- **WHEN** the user opens a dashboard
- **THEN** Studio asks whether to discard the changes first

### Requirement: Device workspace

The editor SHALL switch between Model and Devices, keeping the robot picker, draft, history and save controls. Devices replaces the scene and inspector. New robots including Cloud robots MUST allow omitting CAD. Robots without models start in Devices and can add models later. The command palette SHALL offer Edit device names wherever editing is available.

#### Scenario: Document a robot before CAD is ready

- **WHEN** a user creates a Cloud robot without a model
- **THEN** Devices opens and Save writes the robot with its names to Cloud

### Requirement: Edit device names

Devices SHALL list configured mappings and distinct devices from every open HOOT file including embedded files. Columns are Name, ID, CAN bus and Device type. Search covers all four, each sorts, initially by numeric ID then bus and type. Rows MUST stay still while editing. Support Tab, Enter and arrow navigation, a trailing blank row carrying forward bus and explicit type, and deleting rows or clearing names. Explain grouping with a slash.

#### Scenario: Add a row

- **WHEN** a user fills the blank row
- **THEN** another appears with the same bus and explicit type

### Requirement: Save device changes

Invalid edits MUST show inline errors and prevent saving across the project. Save uses existing project conflict handling and refreshes open logs. Warn about changed entry paths without modifying dashboards.

#### Scenario: Duplicate name

- **WHEN** two devices have the same name
- **THEN** Save stays unavailable until corrected

### Requirement: Detected devices

Detected hardware MUST stay fixed. Unnamed detections are suggestions only. Show inferred types muted, explain inference on hover, and let users pin or unpin a type. Preserve existing explicit types. Suggest known and observed types and buses, accepting custom values. A single observed type defaults to a bare ID. Show conflicting observations and let users resolve a bare mapping by choosing a type. Naming a specific device among multiple models at its address MUST use its type.

#### Scenario: Remove a name

- **WHEN** a user clears a discovered device's name and saves
- **THEN** its mapping disappears and the detected row remains unnamed

### Requirement: Import and copy devices

Import SHALL accept CSV files and pasted comma- or tab-separated text, recognize optional headers, allow mapping or ignoring columns, and use a selected bus (initially rio) if omitted. Preview additions and old and new names by hardware identity, reject invalid batches, and merge in one undo step without removing absent devices. Copy as CSV SHALL include headers and configured rows only, leaving inferred types blank.

#### Scenario: Update names from a spreadsheet

- **WHEN** a user maps a spreadsheet's name and ID columns, chooses a bus and applies the preview
- **THEN** matching names change and new devices are added to the draft
- **AND** one Undo restores the entire previous table
