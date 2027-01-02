# simulator-controls Specification

## Purpose

Define the simulator controls, which let users drive a WPILib robot simulation locally or remotely from Studio the way the Driver Station drives a robot: enabling and disabling it, picking its mode, setting the alliance station and game data, running practice matches, and sending controller input from gamepads and the keyboard. Studio controls the simulation through WPILib's simulation WebSocket server, which accepts one client at a time, separately from the live session's NetworkTables data, so users can hand the simulation to another tool, ex. an agent, while still watching it in Studio.

## Requirements

### Requirement: Simulator only

Studio SHALL offer simulator controls only while the live session is connected to the local simulator, a named simulator session, or the configured remote simulator with a controls URL (see the data-sources spec's connect target selection). Studio MUST NOT offer controls for a robot, whatever its connection target.

#### Scenario: Watch a remote simulator

- **GIVEN** the user configured only a remote NetworkTables URL
- **WHEN** the live session connects to that simulator
- **THEN** Studio receives live data without opening a controls socket or showing a controls card

#### Scenario: Connected to a robot

- **GIVEN** the live session is connected to `10.5.81.2`
- **THEN** the source list shows no simulator controls
- **AND** the command palette doesn't offer Enable robot or Disable robot

#### Scenario: Connected to the simulator

- **WHEN** the live session connects to the simulator
- **THEN** the simulator controls card is shown below the live session's row

### Requirement: Named simulator sessions

Desktop Studio SHALL list active sessions started by the simulator CLI across local projects and worktrees. Each choice SHALL show the session name and offer the full project path in a tooltip. Only when several projects are listed SHALL Studio show the shortest distinguishing folder suffix for each. Watching a session SHALL connect to its NetworkTables server without opening a controls socket or changing saved simulator settings.

#### Scenario: Watch an agent test a robot

- **GIVEN** an agent is driving a named simulator session
- **WHEN** the user chooses Watch simulator session and selects that session
- **THEN** Studio shows the session's live data and leaves controls disconnected
- **AND** Connect simulator controls targets only that session
- **AND** Studio does not offer to stop or restart a different simulation from that session

### Requirement: Switch simulator sessions in the sidebar

The desktop sidebar SHALL show a direct Watch action for one available run and a session picker for several. While watching a run, its name SHALL open the picker when another run is available, even when controls are disconnected or collapsed. The source icon SHALL still toggle visibility. Discovery MUST NOT connect to a simulator's NetworkTables or controls automatically.

#### Scenario: Switch between simulations

- **GIVEN** the user is driving a simulator and another session starts
- **WHEN** the user selects the other session from the current session's name
- **THEN** Studio disables the first simulator and releases its controls
- **AND** the new session opens with controls disconnected
- **AND** returning to the first run in this window resumes its history
- **AND** a new run with the same name starts a separate history

#### Scenario: A watched simulator stops

- **WHEN** the watched run ends
- **THEN** Studio keeps its data and shows it as disconnected
- **AND** the user can choose another run without clearing the recording
- **AND** Studio lists earlier recordings separately from running sessions

### Requirement: Controls card

While the live session is connected to the simulator, the source list SHALL show a card right below the live session's row with a mode dropdown in the header, one full-width button to enable or disable the robot, the alliance station, a keyboard switch when assigned, and a port menu for each controller. The live row MUST still toggle visibility. When the name opens the session picker, the icon toggles visibility.

#### Scenario: Change the alliance station while connected

- **GIVEN** the live session is connected to the simulator
- **WHEN** the user picks Blue 2 in the card
- **THEN** robot code sees Blue 2 without the user opening anything else

### Requirement: Collapse the card

The card's header SHALL show a chevron only when there are controls or troubleshooting instructions to expand. Collapsing connected controls MUST show the robot's enabled state and mode on one line. Studio MUST remember whether the card is collapsed on this device.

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

Studio SHALL use `localhost:3300` for local controls. Remote controls MUST use the URL paired with the connected NetworkTables server, appending `/wpilibws` once. Missing, invalid or mismatched remote settings MUST leave controls off. The card's "…" menu MUST offer Disconnect controls while the controls are connected, and Connect controls while they aren't. The live session MUST keep receiving data whether or not the controls are connected.

#### Scenario: Hand the simulator to an agent

- **GIVEN** Studio is controlling the simulator
- **WHEN** the user chooses Disconnect controls
- **THEN** another program can connect to the simulator's WebSocket server
- **AND** the card shows the disconnected status and menu without a chevron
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

Studio SHALL remember the last mode the user selected on this device. When the controls connect to a disabled simulator, Studio MUST restore that mode without enabling the robot or starting a match. If the robot is already enabled or the user has never selected a mode, Studio MUST keep the simulator's reported mode and enabled state. Studio MUST then send its alliance station and game data (see Alliance station and game data).

#### Scenario: Robot left enabled

- **GIVEN** a Studio window crashed while the robot was enabled in Auto
- **WHEN** Studio connects the controls again
- **THEN** the mode dropdown shows Auto and the button says Disable
- **AND** pressing Disable disables the robot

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

The expanded card SHALL show the available action, Enable or Disable, without repeating the mode and state in a summary. The button MUST show an Enter hint. With the button or expanded card itself focused, Enter MUST toggle the action once per press. While connected, the command palette MUST offer Enable robot and Disable robot. Studio MUST NOT offer an emergency stop.

#### Scenario: Select a mode with the keyboard

- **GIVEN** the mode dropdown is open
- **WHEN** the user highlights Auto and presses Enter
- **THEN** the dropdown closes and the mode changes to Auto

#### Scenario: Hold Enter

- **GIVEN** the robot is disabled and the Enable button has focus
- **WHEN** the user holds Enter
- **THEN** the robot enables and stays enabled until the next press

#### Scenario: Disable with Enter

- **GIVEN** the robot is enabled and the expanded card itself has focus
- **WHEN** the user presses Enter
- **THEN** the robot is disabled

### Requirement: Simulator commands

The command palette SHALL offer simulator settings, Stop simulator while Studio runs a project and the window has no active remote or named simulator session, and Connect or Disconnect simulator controls during a live simulator session. When controls are connected it MUST offer the simulator's modes and, while the robot is enabled with a keyboard assigned, a command to turn keyboard driving on or off.

#### Scenario: Switch modes

- **GIVEN** an enabled simulator in Teleop
- **WHEN** the user chooses Auto in the command palette
- **THEN** the simulator switches to Auto and disables

### Requirement: Autonomous commands

While connected and disabled in Auto or Practice, the command palette SHALL offer Select autonomous routine when the card has choices. It MUST mark the current choice and distinguish multiple selectors by name. Choosing a routine MUST have the same effect as selecting it on the card.

#### Scenario: Search for a routine

- **GIVEN** the disabled simulator in Auto offers Left and Right
- **WHEN** the user searches for Left and selects it
- **THEN** Studio sends Left to the chooser

### Requirement: Mode shortcuts

The mode dropdown SHALL show and accept T for Teleop, A for Auto, U for Test or Utility, and P for Practice or M for Match. These keys MUST select a mode only while the picker has focus. Selecting the current mode MUST leave the robot's enabled state unchanged.

#### Scenario: Select Test

- **GIVEN** the 2026 mode dropdown is open
- **WHEN** the user presses U
- **THEN** the dropdown closes with Test selected

### Requirement: Simulator version

Studio SHALL tell a WPILib 2027 simulator from a 2026 one from the first Driver Station state the simulator reports, since 2027 reports a robot mode and OpModes, and show that version's modes. Until the simulator reports its state, or when its version can't be told, the card MUST show WPILib 2026's modes.

#### Scenario: 2027 simulator

- **WHEN** the controls connect to a WPILib 2027 simulator
- **THEN** the card shows Auto, Teleop, Utility, and Match

### Requirement: 2026 modes

For a WPILib 2026 simulator, the card SHALL offer Teleop, Auto, Practice, and Test. Changing the mode while the robot is enabled MUST disable it first, like the Driver Station.

#### Scenario: Change modes while enabled

- **GIVEN** the robot is enabled in Teleop
- **WHEN** the user picks Auto
- **THEN** the robot is disabled in Auto

### Requirement: 2027 modes and OpModes

For a WPILib 2027 simulator, the card SHALL offer Auto, Teleop, Utility, and Match, the Driver Station's Match Mode, with an OpMode picker below them listing the robot's OpModes for the picked mode, hidden when it has none. Changing the mode or OpMode while the robot is enabled MUST disable it first. Match MUST run a practice match with the Auto OpMode, then the Teleop OpMode.

#### Scenario: Robot without OpModes

- **GIVEN** a 2027 robot whose code has no OpModes
- **THEN** the card shows the modes without an OpMode picker

### Requirement: Remembered OpModes

Studio SHALL remember the OpMode picked for each mode on this device, and pick the robot's first OpMode for a mode when it doesn't have the remembered one.

#### Scenario: Switch back to Teleop

- **GIVEN** the user picked the OpMode "Two piece" in Auto and "Drive" in Teleop
- **WHEN** the user picks Auto, then Teleop
- **THEN** the OpMode picker shows "Drive"

### Requirement: Autonomous selection

In Auto and Practice (Match in 2027), the card SHALL show each live NetworkTables String Chooser with options. While disabled, choosing an option MUST send its name to the table's `selected` topic. The card MUST show the robot's `active` option, or its default when no active option matches.

#### Scenario: Choose a routine before enabling

- **GIVEN** a disabled simulator in Auto with a chooser offering Idle and Left
- **WHEN** the user picks Left and the robot reports Left as active
- **THEN** the card shows Left and keeps the robot disabled
- **AND** enabling locks the selection until the robot is disabled again

### Requirement: Remember autonomous selections

Studio SHALL remember each selection on this device by chooser path. When the controls connect to a disabled simulator, Studio MUST restore each selection once if the chooser offers it before the robot enables.

#### Scenario: Restart a simulator

- **GIVEN** the user selected Practice and picked Left
- **WHEN** the simulator restarts disabled in Teleop
- **THEN** Studio selects Practice without starting a match
- **AND** when the chooser offers Left, Studio sends Left to its `selected` topic

### Requirement: Practice matches

In Practice (Match in 2027), the button SHALL switch between Start match and Stop match, including during the disabled delay between auto and teleop. The card MUST show the robot's state, phase and time left. Robot code MUST see the match time counting down the current phase's time left during the match, and -1 otherwise, like the Driver Station. Stop match MUST disable the robot and end the match. The next match MUST start again from auto.

#### Scenario: 2026 practice match

- **GIVEN** the practice timings are 20 s auto, a 3 s delay, and 140 s teleop
- **WHEN** the user enables the robot in Practice
- **THEN** the robot runs in autonomous, and the card shows Auto with 20 s left
- **AND** after 20 s the robot is disabled and the card shows the delay with 3 s left
- **AND** after 3 s more the robot runs teleoperated, and robot code sees the match time count down from 140
- **AND** after 140 s the robot is disabled

#### Scenario: Stop a practice match

- **GIVEN** a practice match is in teleop
- **WHEN** the user presses Stop match, then Start match
- **THEN** the match starts again from auto

### Requirement: Practice timings

Settings' Simulator section SHALL have Auto, Delay, and Teleop fields, in seconds, for practice matches. Until the user edits one, each MUST show the current season's timing (see the widget-field spec's season match timings), or 15 s auto, a 3 s delay, and 135 s teleop when that season has none. Edited timings MUST be remembered on this device, and Reset MUST return all three to the season's.

#### Scenario: Shorter teleop

- **WHEN** the user sets Teleop to 30
- **THEN** practice matches end 30 s after teleop starts
- **AND** Auto and Delay keep following the season

### Requirement: Alliance station and game data

The card SHALL offer the alliance station, Red 1 to Blue 3 and Red 1 by default, and its "…" menu SHALL open a game data field explaining the game-specific message. Saving an empty field MUST clear the message. Studio MUST remember both on this device, send them whenever the controls connect, and let the user change them whether or not the robot is enabled.

#### Scenario: Game data next time

- **GIVEN** the user set the game data to `R`
- **WHEN** the user restarts Studio and the controls connect to the simulator
- **THEN** robot code sees the game data `R`

### Requirement: Assigned controllers

Studio SHALL assign controllers, each a keyboard controller or a gamepad, to the Driver Station's 6 ports, 0 to 5, leaving gaps where the user wants them. Studio MUST start with one keyboard controller on port 0. Each controller's menu in the card and Settings MUST show its current port checked, offer each free port as a move destination, and allow removing the controller.

#### Scenario: Driver and operator

- **GIVEN** a keyboard controller on port 0 and a gamepad on port 1
- **WHEN** the user moves the gamepad to port 2 from its chip
- **THEN** robot code sees the gamepad on port 2 and nothing on port 1

### Requirement: No controllers assigned

With no controllers assigned, the card SHALL offer Add keyboard and explain that pressing a button on a connected gamepad assigns it.

#### Scenario: Restore keyboard driving

- **GIVEN** the user removed the last controller
- **WHEN** the user clicks Add keyboard in the card
- **THEN** port 0 has a keyboard with the default bindings

### Requirement: Gamepads

Gamepads SHALL drive the robot as Xbox controllers, using the browser's standard gamepad mapping, which can't be changed. A gamepad that isn't assigned MUST get the first port without a controller when it's first pressed, and keep its port by its name. While an assigned gamepad is unplugged, its chip and its row in Settings MUST stay, marked Disconnected, and robot code MUST see its port as unplugged. A gamepad plugged back in MUST return to its port.

#### Scenario: Unplug the operator's gamepad

- **GIVEN** a gamepad on port 2
- **WHEN** the user unplugs it
- **THEN** its chip says Disconnected and robot code sees nothing on port 2
- **WHEN** the user plugs it back in
- **THEN** it's on port 2 again

### Requirement: Wired gamepads on macOS

On macOS, the desktop app SHALL also read wired gamepads using the USB Game Input Protocol that the OS does not handle, without a separate driver or service. They MUST use the same controls and port assignments as other gamepads. Studio MUST distinguish identical native gamepads by their physical USB ports and release the interfaces when no window uses simulator controls or Settings.

#### Scenario: Two identical wired gamepads on macOS

- **GIVEN** two identical USB gamepads assigned to ports 1 and 2
- **WHEN** the user unplugs the gamepad on port 1
- **THEN** port 2 keeps receiving only the second gamepad's inputs
- **AND** reconnecting the first gamepad to the same USB port restores it on port 1

### Requirement: Controller rumble

Studio SHALL play each port's left and right rumble on the gamepad assigned to that port when the browser supports dual rumble or the macOS desktop app reads the gamepad over USB. Each motor MUST keep its last strength until the simulator changes it. Studio SHALL stop rumble when controls disconnect or the gamepad loses its assignment.

#### Scenario: Change one motor

- **GIVEN** a keyboard on port 0 and a gamepad on port 2
- **WHEN** the simulator requests full rumble on both motors of port 2 and then sets only the left motor to zero
- **THEN** only the right motor continues to rumble
- **AND** moving the gamepad to a port with no rumble stops it

### Requirement: Keyboard controllers

A keyboard controller SHALL act as an Xbox controller driven by keys, and any number of ports MAY have one, each with its own key bindings. The initial keyboard and one restored from the empty card MUST use the default key layout. Keyboards added in Settings MUST start with no keys bound. A key MUST drive only one control across all keyboard controllers.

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

The Keyboard switch SHALL turn on when the robot enables and off when it disables. While enabled, users MUST be able to switch all keyboard ports off or on without affecting the robot or gamepads. Esc MUST turn keyboard driving off. While driving, Studio MUST pause shortcuts except the command palette shortcut and send bound keys even after the user clicks a dashboard. Text fields, selectors, dialogs, menus and key binding capture MUST keep their own input.

#### Scenario: Drive in Teleop

- **GIVEN** a keyboard controller and a disabled robot in Teleop
- **WHEN** the user clicks Enable, holds W and clicks a graph
- **THEN** the left stick stays forward until the user releases W
- **AND** Space clicks the right stick without pausing playback

#### Scenario: Turn the keyboard off for one run

- **GIVEN** the user is holding W while driving
- **WHEN** the user turns off Keyboard
- **THEN** the left stick centers and the robot stays enabled
- **AND** the keyboard stays off until the user turns it on or disables and re-enables the robot

### Requirement: Release held controls

Studio SHALL release held keys when the window loses focus or the user starts editing, and gamepads when the window loses focus. Repeated keydown events MUST NOT reactivate released keys.

#### Scenario: Return to the window

- **GIVEN** the user held W and switched windows
- **WHEN** the user returns while W is still repeating
- **THEN** the stick stays centered until a fresh press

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

### Requirement: Keyboard selection in Settings

Settings SHALL show bindings for one keyboard at a time, with a port selector when there are multiple keyboards. Adding a keyboard MUST select it for editing.

#### Scenario: Configure a second keyboard

- **GIVEN** the user is editing keys on port 0
- **WHEN** the user adds a keyboard on port 1
- **THEN** only port 1's bindings are shown
- **AND** selecting port 0 shows its bindings again

### Requirement: Key bindings in Settings

Each keyboard controller in Settings SHALL list its controls in groups: the left and right stick, each with four directions and its click, the triggers and bumpers, the face buttons, the D-pad, and Back and Start. Clicking a control and pressing a key MUST bind that key to it, replacing its key, and Esc MUST cancel. Each control MUST have a button to unbind it. Binding a key another control uses MUST move it, saying which control and controller it was taken from.

#### Scenario: Take a key from another control

- **GIVEN** K is bound to the right trigger on port 0
- **WHEN** the user binds K to A on port 1
- **THEN** K drives A on port 1, and port 0's right trigger is unbound
- **AND** Studio says it moved K from port 0's right trigger

### Requirement: Reserved keys

Esc, Enter, and Tab SHALL NOT be bound to a control, since they release keyboard control, control the robot, and move focus.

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

In the desktop app, Studio SHALL offer Start simulator (F5, like WPILib's editor extension) for the robot projects added in Settings, from the command palette and each project's menu in Settings. It MUST run the project's simulation and connect the live session to it, showing a "Starting simulator…" toast while Gradle builds the project and the live session connects. The toast MUST disappear when the session connects, the connection attempt is cancelled, or the simulation exits.

#### Scenario: Start from Settings

- **GIVEN** the user has at least one dashboard
- **WHEN** Studio starts a simulator from Settings
- **THEN** Studio opens the first dashboard and shows the simulator on the timeline

#### Scenario: Restart a hidden simulator

- **GIVEN** the user has hidden the simulator on a dashboard
- **WHEN** Studio restarts the simulator
- **THEN** Studio keeps the current dashboard and shows the simulator on the timeline again
- **AND** existing samples and the visibility of other sources stay unchanged

#### Scenario: Start with a robot recording

- **GIVEN** the user has a disconnected robot recording
- **WHEN** the user starts a local simulator
- **THEN** Studio asks before replacing the recording
- **AND** cancelling keeps the recording and stops the launch
- **AND** switching makes Studio wait for the local simulator while the project builds

#### Scenario: Another simulator is running

- **GIVEN** another process is listening on local port 5810 or 3300
- **WHEN** the user starts a simulation
- **THEN** Studio identifies the busy port without changing the project, running Gradle or stopping the other process
- **AND** the user can start the simulation as soon as both ports are free, without restarting Studio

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

#### Scenario: A robot in a mapped folder

- **GIVEN** a build that includes `comp` and sets `project(':comp').projectDir = file('robots/competition')` in `settings.gradle`
- **WHEN** the user starts `comp` and accepts the changes
- **THEN** Studio updates only `robots/competition/build.gradle` and runs the root wrapper with the task qualified by `:comp`

### Requirement: Which project F5 runs

When Studio is not running a simulation, F5 SHALL run the project last started, or the only project, and otherwise ask which one in the command palette, which lists the project last started first. Without any project, F5 MUST ask for the robot code's folder, add it (see the widget-robot spec's [starter robot config](../widget-robot/spec.md#requirement-starter-robot-config)), then start its simulation.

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

### Requirement: Restart the simulator

While Studio runs a simulation and the window has no active remote or named simulator session, the controls card SHALL show a Restart simulator button and the command palette SHALL offer Restart simulator. The button, command and F5 MUST wait for the simulation to stop, then start the same project and module and reconnect.

#### Scenario: Restart a project with several robots

- **GIVEN** Studio is running one of two robots in a project
- **WHEN** the user presses F5
- **THEN** Studio stops and restarts that robot without asking which one to run

### Requirement: Stop the simulator

While Studio runs a simulation, it MUST NOT offer Start simulator. The local simulator card's "…" menu SHALL offer Stop simulator. Studio MUST stop the simulation when it quits. When the simulation stops without the user stopping it, ex. a build error or robot code crashing, the window that started it MUST say so with the last lines Gradle printed.

#### Scenario: Switch to a remote or named simulator

- **GIVEN** Studio is running a local simulation
- **WHEN** the user connects to a remote or named simulator
- **THEN** the controls card and command palette omit Stop simulator and Restart simulator, and F5 leaves both simulations running
- **WHEN** the remote or named simulator disconnects
- **THEN** the command palette offers Stop simulator and Restart simulator for the local project again

#### Scenario: Build error

- **GIVEN** robot code that doesn't compile
- **WHEN** the user starts the simulator
- **THEN** Studio says the simulator stopped, showing Gradle's error

### Requirement: Programmatic simulator access

Desktop extensions SHALL start or restart the simulator through the same workflow as F5. Studio owns the resulting process. Web and desktop extensions and agents SHALL be able to watch an explicit NetworkTables endpoint without claiming simulator controls. Native mobile and Systemcore lack this simulator workflow.

#### Scenario: An extension starts a simulator

- **WHEN** an extension calls `startSimulator()` on desktop
- **THEN** Studio uses the same project selection and build prompts as F5
- **AND** unloading the extension leaves the simulation running

#### Scenario: Watch an explicit address

- **WHEN** an extension calls `watchSimulator()` or an agent passes `host`, `port`, or both to `source_update`
- **THEN** Studio connects only to that endpoint, defaulting to localhost and port 5810 for bare hosts
- **AND** even after reconnecting or restoring a recording, Studio never automatically opens simulator controls
- **AND** NetworkTables tuning remains available
- **AND** replacing a live recording requires user confirmation for extensions and fails for agents

#### Scenario: Automatic detection

- **WHEN** an agent calls `source_update` without arguments
- **THEN** Studio still checks the configured robot and simulator
