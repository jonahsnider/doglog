# extension-ui Specification

## Purpose

Define the components that extensions can use from Studio in their own widgets and pages: built-in widgets, pickers, and displays. For example, a match review page can put Studio's graph and field beside its own list of events.

## Requirements

### Requirement: Show built-in widgets

The SDK SHALL offer a React component for each of these widgets: value, graph, field, robot, swerve, histogram, table, console, controller, and LEDs. They MUST look and behave like the same widget on a dashboard, without a pane's title and controls. Each fills its container, and its menus, tooltips, and scrolling MUST stay inside the extension's frame.

#### Scenario: Display only

- **WHEN** an extension turns off interaction for a graph
- **THEN** clicking, scrolling, and keyboard focus don't reach it
- **AND** it still follows the timeline

### Requirement: Configure widgets with props

Props SHALL set the widget's entries, roles, colors, and options. Nothing about the widget is saved on a dashboard. A change made in the widget, ex. a field's view, MUST last until the extension changes that prop, and be reported to the extension.

#### Scenario: Entry in several logs

- **GIVEN** two visible logs with `/Robot/Velocity`
- **WHEN** an extension shows a graph of `/Robot/Velocity` by name
- **THEN** the graph shows it from both logs
- **AND** a graph of one log's entry shows only that log

#### Scenario: Change the view in the widget

- **GIVEN** an extension shows a field in 2D
- **WHEN** the user switches it to 3D
- **THEN** the field shows in 3D and the extension is told its options
- **AND** the dashboard's saved configuration stays the same

### Requirement: Draw configured robots

Field, robot and swerve widgets SHALL draw any robot from the user's projects by name, with the same models, moving parts and dimensions as on a dashboard. Each field entry MAY name its own robot. Without a name, they MUST use the robot picked last on the device. A frame MUST only be sent a robot's models once it draws that robot. Field overlays from extensions aren't shown.

#### Scenario: Two robots on a field

- **GIVEN** projects with robots named "Competition" and "Practice"
- **WHEN** an extension shows a field with a pose for each robot
- **THEN** each pose is drawn with its robot's model
- **AND** the entries in each robot's configuration move its parts

#### Scenario: Unknown robot

- **WHEN** an extension names a robot that isn't added on the device
- **THEN** the drivebase is drawn with a note saying so

### Requirement: Follow the timeline

Widgets and displays SHALL follow Studio's cursor, playback, hovered time, and visible range by default, and changes made in them MUST apply to Studio. A widget MAY have its own time, visible range, or both. Changes to those MUST only be reported to the extension, which decides what's shown.

#### Scenario: Compare two moments

- **GIVEN** a page with a graph that follows Studio and one with its own time
- **WHEN** the user clicks in the graph with its own time
- **THEN** the extension is told the time clicked
- **AND** Studio's cursor and the other graph stay where they are

#### Scenario: Own range while following live data

- **GIVEN** Studio follows a live source that has 60 s of data
- **WHEN** an extension shows a graph with a visible range of 0 to 10 s
- **THEN** the graph keeps showing 0 to 10 s
- **AND** panning it doesn't stop Studio from following

### Requirement: Pick and display data

The SDK SHALL offer Studio's entry picker, source picker, and time range picker, its icon for an entry's type, and its formatting of values and times. The time range picker MUST change the range that Studio's graphs show unless the extension passes a value. Displays MUST use the user's unit settings.

#### Scenario: Pick a pose

- **GIVEN** an entry picker limited to `struct:Pose2d`
- **WHEN** the user searches it
- **THEN** only matching `Pose2d` entries of visible sources are listed
- **AND** the extension gets the entry with its source

### Requirement: Match Studio's appearance

Components SHALL use the user's theme, colors, contrast, motion, and fonts, and follow changes to them. Studio's component styles MUST NOT change the extension's own elements unless the extension asks for Studio's theme. Then other components from the same design system in the extension MUST match Studio.

#### Scenario: Switch to light mode

- **GIVEN** an extension shows a graph in dark mode
- **WHEN** the user switches Studio to light mode
- **THEN** the graph switches without reloading the extension

### Requirement: Run in the extension's frame

Studio SHALL supply the widgets' code and assets, so they always match the installed version of Studio and extensions don't package them. The code MUST run inside the extension's sandboxed frame. Studio MUST NOT run code or show markup from the frame, and MUST ignore requests from it that aren't valid. The frame MUST NOT be sent the address of the robot.

#### Scenario: Work offline

- **GIVEN** the web app is installed and an extension showed a graph before
- **WHEN** the user opens the extension without a connection
- **THEN** the graph shows

### Requirement: Only load what's shown

A frame SHALL load each widget's code when it first shows one, and MUST only get the history of entries its widgets read. Studio MUST stop sending an entry once no widget reads it, let go of a removed widget's data while the rest of the page stays open, and send nothing to hidden frames.

#### Scenario: Remove a widget

- **GIVEN** a page with a graph that has its own visible range
- **WHEN** the extension removes the graph and later shows another
- **THEN** Studio stops sending the first graph data
- **AND** the page doesn't use more memory each time

#### Scenario: Lose the connection

- **GIVEN** a widget's code can't be downloaded
- **WHEN** the extension shows the widget
- **THEN** an error appears in its place and the rest of the extension keeps working
- **AND** showing the widget again tries the download again
