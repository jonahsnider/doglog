# simulator-controls Specification

## Purpose

Define the simulator controls, which let users drive a WPILib robot simulation on their computer from Studio the way the Driver Station drives a robot: enabling and disabling it, picking its mode, setting the alliance station and game data, running practice matches, and sending controller input from gamepads and the keyboard. Studio controls the simulation through WPILib's simulation WebSocket server, which accepts one client at a time, separately from the live session's NetworkTables data, so users can hand the simulation to another tool, ex. an agent, while still watching it in Studio.

## Requirements

### Requirement: Simulator only

Studio SHALL offer simulator controls only while the live session is connected to the simulator on this computer (see the data-sources spec's connect target selection). Studio MUST NOT offer controls for a robot, whatever its connection target.

#### Scenario: Connected to a robot

- **GIVEN** the live session is connected to `10.5.81.2`
- **THEN** the source list shows no simulator controls
- **AND** the command palette doesn't offer Enable robot or Disable robot

#### Scenario: Connected to the simulator

- **WHEN** the live session connects to the simulator
- **THEN** the simulator controls card is shown below the live session's row

### Requirement: Controls card

While the live session is connected to the simulator, the source list SHALL show a card right below the live session's row with the robot's state (Enabled or Disabled, and its mode), the modes, Enable and Disable buttons, the alliance station, the game data, and one chip per assigned controller with its port and name. Clicking, tapping, or pressing Enter on the live session's row MUST still hide or show the source, as for any source.

#### Scenario: Change the alliance station while connected

- **GIVEN** the live session is connected to the simulator
- **WHEN** the user picks Blue 2 in the card
- **THEN** robot code sees Blue 2 without the user opening anything else

### Requirement: Collapse the card

The card's header SHALL have a chevron that collapses the card to one line showing whether the robot is enabled and its mode, and expands it again. Studio MUST remember whether the card is collapsed on this device.

#### Scenario: Collapsed card

- **GIVEN** the user collapsed the card
- **WHEN** the robot is enabled in Teleop
- **THEN** the card's one line shows Enabled and Teleop
- **AND** the card is still collapsed after Studio restarts

### Requirement: Controls in the sidebar rail

While the sidebar is collapsed to its rail and the simulator controls are offered, the live session's icon in the rail SHALL show a dot while the robot is enabled. The card MUST stay part of the sidebar, shown while the sidebar is expanded or peeking over the main area, and clicking the live session's icon in the rail MUST still hide or show the source.

#### Scenario: Enable while peeking

- **GIVEN** the sidebar is collapsed to its rail and the live session is connected to the simulator
- **WHEN** the user points at the rail until the sidebar peeks out and presses Enable in the card
- **THEN** the robot is enabled, and once the sidebar stops peeking the live session's icon shows a dot

### Requirement: No controls on phones

The phone layout MUST NOT show the simulator controls, since a simulator only runs on the computer Studio connects from.

#### Scenario: Narrow window

- **GIVEN** the live session is connected to the simulator
- **WHEN** the window is narrowed to the phone layout
- **THEN** the card isn't shown

### Requirement: Control connection

Studio SHALL connect the controls to the simulator's WebSocket server at `localhost:3300` whenever the live session connects to the simulator. The card's "…" menu MUST offer Disconnect controls while the controls are connected, and Connect controls while they aren't. The live session MUST keep receiving data whether or not the controls are connected.

#### Scenario: Hand the simulator to an agent

- **GIVEN** Studio is controlling the simulator
- **WHEN** the user chooses Disconnect controls
- **THEN** another program can connect to the simulator's WebSocket server
- **AND** Studio keeps showing the simulator's live data

### Requirement: Stay disconnected

After Disconnect controls, Studio SHALL NOT connect the controls again until the user chooses Connect controls or the live session connects to the simulator again.

#### Scenario: Simulator restarts

- **GIVEN** the user chose Disconnect controls
- **WHEN** the simulator restarts and the live session reconnects to it
- **THEN** Studio connects the controls again

### Requirement: Release the simulator

Before the controls disconnect, whether from Disconnect controls, disconnecting or clearing the live session, or closing or reloading the window, Studio SHALL disable the robot and release every controller input, since the simulator keeps the last state a client sent.

#### Scenario: Close the window while driving

- **GIVEN** the robot is enabled and the user is holding W on a keyboard controller
- **WHEN** the user closes the window
- **THEN** the robot is disabled and its controllers are released

### Requirement: Simulator's own state

When the controls connect, the card SHALL show whether the robot is enabled and its mode as the simulator reports them, ex. still enabled after a Studio window was closed without disabling it, rather than assuming the robot is disabled. Studio MUST then send its alliance station and game data (see Alliance station and game data).

#### Scenario: Robot left enabled

- **GIVEN** a Studio window crashed while the robot was enabled in Auto
- **WHEN** Studio connects the controls again
- **THEN** the card shows Enabled and Auto
- **AND** the user can press Disable

### Requirement: Another client has the simulator

When the simulator's WebSocket server refuses the controls because another client, ex. another app or Studio window, is connected, the card SHALL say another app is controlling the simulator and offer Connect controls. Studio MUST NOT keep trying to connect the controls on its own.

#### Scenario: Agent is driving

- **GIVEN** an agent is driving the simulator over its WebSocket server
- **WHEN** the live session connects to the simulator
- **THEN** the card says another app is controlling the simulator
- **AND** the live session shows the simulator's data
- **WHEN** the agent disconnects and the user chooses Connect controls
- **THEN** Studio controls the simulator

### Requirement: Simulator not set up

When the live session is connected to the simulator but nothing answers at `localhost:3300`, the card SHALL say the simulator can't be controlled and how to set it up: turn on WPILib's WebSocket server in `build.gradle` (`wpi.sim.addWebsocketsServer().defaultEnabled = true`), and turn off the simulation GUI or its Driver Station with its "Turn off DS" option, since it overwrites controller input.

#### Scenario: Simulator without the WebSocket server

- **GIVEN** a simulator whose `build.gradle` doesn't turn on WPILib's WebSocket server
- **WHEN** the live session connects to it
- **THEN** the card says the simulator can't be controlled, with the setup steps

### Requirement: Driver Station updates

While the controls are connected, Studio SHALL send the robot's enabled state, mode, alliance station, game data, match time, and controller inputs to the simulator every 20 ms, like the Driver Station, so robot code sees each change within 20 ms.

#### Scenario: Release a key

- **GIVEN** the user is driving with W held
- **WHEN** the user releases W
- **THEN** robot code sees the left stick centered within 20 ms

### Requirement: Enable and disable

The card SHALL offer Enable and Disable buttons. Pressing Enter while focus is in the card MUST disable the robot, like the Driver Station. While the controls are connected, the command palette MUST offer Enable robot and Disable robot. Studio MUST NOT offer an emergency stop.

#### Scenario: Disable with Enter

- **GIVEN** the robot is enabled and focus is in the card
- **WHEN** the user presses Enter
- **THEN** the robot is disabled

### Requirement: Simulator version

Studio SHALL tell a WPILib 2027 simulator from a 2026 one from the first Driver Station state the simulator reports, since 2027 reports a robot mode and OpModes, and show that version's modes. Until the simulator reports its state, or when its version can't be told, the card MUST show WPILib 2026's modes.

#### Scenario: 2027 simulator

- **WHEN** the controls connect to a WPILib 2027 simulator
- **THEN** the card shows Auto, Teleop, Utility, and Match

### Requirement: 2026 modes

For a WPILib 2026 simulator, the card SHALL offer Teleop, Auto, Practice, and Test, starting on Teleop. Changing the mode while the robot is enabled MUST disable it first, like the Driver Station.

#### Scenario: Change modes while enabled

- **GIVEN** the robot is enabled in Teleop
- **WHEN** the user picks Auto
- **THEN** the robot is disabled in Auto

### Requirement: 2027 modes and OpModes

For a WPILib 2027 simulator, the card SHALL offer Auto, Teleop, Utility, and Match, the Driver Station's Match Mode, starting on Teleop, with an OpMode picker below them listing the robot's OpModes for the picked mode, hidden when it has none. Changing the mode or OpMode while the robot is enabled MUST disable it first. Match MUST run a practice match with the Auto OpMode, then the Teleop OpMode.

#### Scenario: Robot without OpModes

- **GIVEN** a 2027 robot whose code has no OpModes
- **THEN** the card shows the modes without an OpMode picker

### Requirement: Remembered OpModes

Studio SHALL remember the OpMode picked for each mode on this device, and pick the robot's first OpMode for a mode when it doesn't have the remembered one.

#### Scenario: Switch back to Teleop

- **GIVEN** the user picked the OpMode "Two piece" in Auto and "Drive" in Teleop
- **WHEN** the user picks Auto, then Teleop
- **THEN** the OpMode picker shows "Drive"

### Requirement: Practice matches

In Practice (Match in WPILib 2027), Enable SHALL run a practice match: auto, then a delay with the robot disabled, then teleop, ending disabled. The card MUST show the match's phase and the time left in it. Robot code MUST see the match time counting down the current phase's time left during the match, and -1 otherwise, like the Driver Station. Disable MUST stop the match, and the next Enable MUST start it again from auto.

#### Scenario: 2026 practice match

- **GIVEN** the practice timings are 20 s auto, a 3 s delay, and 140 s teleop
- **WHEN** the user enables the robot in Practice
- **THEN** the robot runs in autonomous, and the card shows Auto with 20 s left
- **AND** after 20 s the robot is disabled and the card shows the delay with 3 s left
- **AND** after 3 s more the robot runs teleoperated, and robot code sees the match time count down from 140
- **AND** after 140 s the robot is disabled

#### Scenario: Stop a practice match

- **GIVEN** a practice match is in teleop
- **WHEN** the user presses Disable, then Enable
- **THEN** the match starts again from auto

### Requirement: Practice timings

Settings' Simulator section SHALL have Auto, Delay, and Teleop fields, in seconds, for practice matches. Until the user edits one, each MUST show the current season's timing (see the widget-field spec's season match timings), or 15 s auto, a 3 s delay, and 135 s teleop when that season has none. Edited timings MUST be remembered on this device, and Reset MUST return all three to the season's.

#### Scenario: Shorter teleop

- **WHEN** the user sets Teleop to 30
- **THEN** practice matches end 30 s after teleop starts
- **AND** Auto and Delay keep following the season

### Requirement: Alliance station and game data

The card SHALL offer the alliance station, Red 1 to Blue 3 and Red 1 by default, and a game data field. Studio MUST remember both on this device, send them whenever the controls connect, and let the user change them whether or not the robot is enabled.

#### Scenario: Game data next time

- **GIVEN** the user set the game data to `R`
- **WHEN** the user restarts Studio and the controls connect to the simulator
- **THEN** robot code sees the game data `R`

### Requirement: Assigned controllers

Studio SHALL assign controllers, each a keyboard controller or a gamepad, to the Driver Station's 6 ports, 0 to 5, leaving gaps where the user wants them. Studio MUST start with one keyboard controller on port 0. Each controller chip in the card MUST open a menu that moves it to a port without a controller, or removes it.

#### Scenario: Driver and operator

- **GIVEN** a keyboard controller on port 0 and a gamepad on port 1
- **WHEN** the user moves the gamepad to port 2 from its chip
- **THEN** robot code sees the gamepad on port 2 and nothing on port 1

### Requirement: Gamepads

Gamepads SHALL drive the robot as Xbox controllers, using the browser's standard gamepad mapping, which can't be changed. A gamepad that isn't assigned MUST get the first port without a controller when it's first pressed, and keep its port by its name. While an assigned gamepad is unplugged, its chip and its row in Settings MUST stay, marked Disconnected, and robot code MUST see its port as unplugged. A gamepad plugged back in MUST return to its port.

#### Scenario: Unplug the operator's gamepad

- **GIVEN** a gamepad on port 2
- **WHEN** the user unplugs it
- **THEN** its chip says Disconnected and robot code sees nothing on port 2
- **WHEN** the user plugs it back in
- **THEN** it's on port 2 again

### Requirement: Keyboard controllers

A keyboard controller SHALL act as an Xbox controller driven by keys, and any number of ports MAY have one, each with its own key bindings. The keyboard controller Studio starts with MUST use the default key layout, and keyboard controllers added later MUST start with no keys bound. A key MUST drive only one control across all keyboard controllers.

#### Scenario: Press buttons on two controllers

- **GIVEN** keyboard controllers on ports 0 and 1, with A on port 1 bound to N
- **WHEN** the user holds U and N while driving
- **THEN** robot code sees A pressed on both controllers

### Requirement: Default key layout

The default key layout SHALL drive the sticks and triggers the way FRC driving simulators commonly do, with buttons as in Default button keys:

| Control                    | Key        |
| -------------------------- | ---------- |
| Left stick                 | W, A, S, D |
| Right stick left and right | J, L       |
| Left and right trigger     | Shift, K   |

The right stick's up and down, and the left stick's click, MUST start unbound.

#### Scenario: Drive forward

- **GIVEN** the default keyboard controller on port 0
- **WHEN** the user holds W while driving
- **THEN** robot code sees port 0's left stick pushed fully forward

### Requirement: Default button keys

The default key layout SHALL press buttons the way FRC driving simulators commonly do:

| Control                     | Key            |
| --------------------------- | -------------- |
| Left and right bumper       | Q, E           |
| A, B, X, Y                  | U, O, I, V     |
| D-pad up, down, left, right | `;`, Z, `'`, X |
| Start, Back                 | R, Backspace   |
| Right stick click           | Space          |

#### Scenario: Press A

- **GIVEN** the default keyboard controller on port 0
- **WHEN** the user holds U while driving
- **THEN** robot code sees A pressed on port 0

### Requirement: When the keyboard drives

Keyboard controllers SHALL drive the robot only while focus is in the card, outside the game data field, and the robot is enabled. While they do, Studio's shortcuts MUST be paused (see the keyboard-shortcuts spec) and the card MUST say the keyboard is driving. Esc MUST move focus out of the card. Studio MUST release every key when focus leaves the card or the window, and every gamepad input when focus leaves the window, without disabling the robot.

#### Scenario: Space doesn't pause playback

- **GIVEN** the robot is enabled and focus is in the card
- **WHEN** the user presses Space
- **THEN** robot code sees the right stick clicked
- **AND** playback doesn't toggle

#### Scenario: Click away while driving

- **GIVEN** the user is holding W while driving
- **WHEN** the user clicks a graph
- **THEN** robot code sees the left stick centered
- **AND** the robot stays enabled, and a gamepad can keep driving it

### Requirement: Keyboard axes

Keys SHALL push sticks and triggers all the way. A stick MUST stay on the unit circle, so two directions together push it about 0.71 each way, and keys for opposite directions MUST cancel out.

#### Scenario: Diagonal

- **WHEN** the user holds W and D while driving
- **THEN** robot code sees the left stick at about 0.71 forward and 0.71 right

### Requirement: Controllers in Settings

Settings' Simulator section SHALL list only assigned controllers, one row each with its port, its name (Keyboard or the gamepad's name), and a menu to move it to a port without a controller or remove it. An Add controller button MUST offer a keyboard controller and each connected gamepad that isn't assigned, adding it to the first port without a controller, and MUST be disabled while all 6 ports have one.

#### Scenario: Default

- **WHEN** the user opens Settings for the first time
- **THEN** the Simulator section lists one controller, Keyboard on port 0

### Requirement: Key bindings in Settings

Each keyboard controller in Settings SHALL list its controls in groups: the left and right stick, each with four directions and its click, the triggers and bumpers, the face buttons, the D-pad, and Back and Start. Clicking a control and pressing a key MUST bind that key to it, replacing its key, and Esc MUST cancel. Each control MUST have a button to unbind it. Binding a key another control uses MUST move it, saying which control and controller it was taken from.

#### Scenario: Take a key from another control

- **GIVEN** K is bound to the right trigger on port 0
- **WHEN** the user binds K to A on port 1
- **THEN** K drives A on port 1, and port 0's right trigger is unbound
- **AND** Studio says it moved K from port 0's right trigger

### Requirement: Reserved keys

Esc, Enter, and Tab SHALL NOT be bound to a control, since they leave the card, disable the robot, and move focus.

#### Scenario: Press Tab while binding

- **GIVEN** the user clicked A to bind it
- **WHEN** the user presses Tab
- **THEN** A keeps its key, and focus moves to the next control

### Requirement: Reset and clear key bindings

Each keyboard controller in Settings SHALL offer Reset to defaults, which binds the default key layout, taking its keys from other keyboard controllers, and Clear bindings, which unbinds every key. Both MUST ask first, listing what will change, including keys taken from other controllers.

#### Scenario: Reset the second keyboard controller

- **GIVEN** keyboard controllers on ports 0 and 1, with port 0 using the default layout
- **WHEN** the user chooses Reset to defaults on port 1 and confirms
- **THEN** port 1 uses the default layout and port 0 has no keys bound

### Requirement: Start the simulator

In the desktop app, Studio SHALL offer Start simulator (F5, like WPILib's editor extension) for the robot projects added in Settings, from the command palette and each project's menu in Settings. It MUST run the project's simulation and connect the live session to it, waiting while Gradle builds the project.

#### Scenario: Start with F5

- **GIVEN** one robot project added in Settings, whose `build.gradle` is set up for the simulator controls
- **WHEN** the user presses F5
- **THEN** the project's simulation starts, the live session connects to it, and the card shows its controls

### Requirement: Simulate a Gradle subproject

For a Gradle root that declares GradleRIO without applying it, Studio SHALL look for robot subprojects included in settings.gradle. It MUST ask which robot to simulate when there are several, change only the selected robot's build.gradle after confirmation, and run its qualified task with the root wrapper.

#### Scenario: Several robots in one build

- **GIVEN** a root declaring GradleRIO with `apply false`, a shared library and two robot subprojects
- **WHEN** the user chooses Start simulator, picks one of the two robots and accepts the changes
- **THEN** only that robot's build file changes and only its simulation starts

### Requirement: Which project F5 runs

F5 SHALL run the project last started, or the only project, and otherwise ask which one in the command palette, which lists the project last started first. Without any project, F5 MUST ask for the robot code's folder, add it (see the widget-robot spec's [starter robot config](../widget-robot/spec.md#requirement-starter-robot-config)), then start its simulation.

#### Scenario: First start at kickoff

- **GIVEN** no robot projects, and robot code without a robot config
- **WHEN** the user presses F5, picks the robot code's folder, and accepts the starter config
- **THEN** the project is added and its simulation starts, after asking to change `build.gradle` when it needs it

#### Scenario: Several projects

- **GIVEN** two robot projects added in Settings, and neither started before
- **WHEN** the user presses F5
- **THEN** the command palette asks which project to simulate

### Requirement: Set up build.gradle

Before Start simulator runs a project whose `build.gradle` doesn't turn on WPILib's WebSocket server, or turns on the simulation GUI, which overwrites controller input, Studio SHALL ask first, listing each change. Agreeing MUST turn the WebSocket server on and the GUI off, then start the simulation. Cancelling MUST leave `build.gradle` unchanged and not start it.

#### Scenario: First start

- **GIVEN** a robot project with WPILib's template `build.gradle`, which turns on the simulation GUI
- **WHEN** the user chooses Start simulator and agrees to change `build.gradle`
- **THEN** `build.gradle` turns on the WebSocket server and turns off the GUI, and the project's simulation starts

### Requirement: Stop the simulator

While a simulation Studio started runs, the card's "…" menu SHALL offer Stop simulator, and Start simulator MUST NOT be offered. Studio MUST stop the simulation when it quits. When the simulation stops without the user stopping it, ex. a build error or robot code crashing, the window that started it MUST say so with the last lines Gradle printed.

#### Scenario: Build error

- **GIVEN** robot code that doesn't compile
- **WHEN** the user starts the simulator
- **THEN** Studio says the simulator stopped, showing Gradle's error
