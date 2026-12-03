# performance Specification

## Purpose

Define performance targets that keep Studio fast and responsive when loading large logs and streaming live data, measured on a typical FRC team laptop.

## Requirements

### Requirement: Web bundles exclude native APIs

Studio's production web build MUST NOT ship native desktop API packages in its JavaScript, including lazy chunks and workers.

#### Scenario: A native dependency survives tree shaking

- **WHEN** a production web build would emit code from a native desktop API package
- **THEN** the build fails and identifies the module that would ship

### Requirement: Fast log loading

Studio SHALL make a 100 MB log ready to browse within about 3 seconds.

#### Scenario: Full match log

- **WHEN** the user opens a 100 MB log
- **THEN** the entry browser and widgets are usable within about 3 seconds

### Requirement: Immediate first paint

Studio SHALL paint the shape of its frame, the sidebar and page containers without content, before the app's script runs. The shape MUST use the saved colors and transparency, and the saved sidebar and entry browser layout, so nothing moves or changes color when the app's content quickly fades in over it. The page MUST NOT go blank in between. Phones, whose layout differs, MAY skip it.

#### Scenario: Cold start

- **WHEN** the user opens Studio
- **THEN** the sidebar area and page containers paint in the saved colors before the app's script finishes loading
- **AND** the app's content fades in over them once it renders, without anything moving

#### Scenario: Collapsed sidebar

- **GIVEN** the user collapsed the sidebar
- **WHEN** they open Studio
- **THEN** the first paint already has the narrow sidebar
- **AND** in the macOS app, the page is already below the title bar's strip

#### Scenario: Reduced motion

- **GIVEN** the system or the reduce motion setting reduces motion
- **WHEN** the first page renders
- **THEN** its content appears without fading

### Requirement: Desktop window shows with the first paint

The desktop app SHALL show its window as soon as the frame's shape paints, in its restored size and position, with the window's backdrop already tinted with the theme's colors. When it can't tint the backdrop before the app loads, ex. the first launch in a color mode, it MAY show the window once the app renders instead.

#### Scenario: Launch

- **GIVEN** Studio ran before in the current color mode
- **WHEN** the user opens the desktop app
- **THEN** its window appears with the frame's shape before the app renders
- **AND** the backdrop doesn't change color when the app renders

### Requirement: Responsive UI

The UI MUST remain responsive while loading logs or receiving live data.

#### Scenario: Interact during load

- **GIVEN** a large log is loading
- **WHEN** the user opens Settings or switches dashboards
- **THEN** the UI responds without freezing

### Requirement: Low live latency

Live values SHALL appear on screen within about 100 ms of being received.

#### Scenario: Live update

- **GIVEN** the cursor is following live data
- **WHEN** a new value arrives
- **THEN** widgets show it within about 100 ms

### Requirement: Smooth rendering

Time-series widgets SHALL render at 60 frames per second while scrubbing or streaming.

#### Scenario: Scrubbing

- **WHEN** the user scrubs the timeline with several graphs open
- **THEN** the graphs update at 60 frames per second

### Requirement: Light 3D field

The 3D field model SHALL add at most about 1 MB to the app as downloaded, and a field widget in 3D SHALL render at 60 frames per second while playing back on a typical school laptop with integrated graphics.

#### Scenario: Play back in 3D

- **GIVEN** a field widget in 3D showing a robot, its parts, and a path
- **WHEN** the user plays back a match
- **THEN** the field widget updates at 60 frames per second

### Requirement: Raw CAD robots

Robot widgets, field widgets in 3D, and the [Robot editor](../robot-editor/spec.md) SHALL draw robots from CAD exported straight from a CAD tool, without optimizing it, ex. a full robot of about 3 million triangles in about 40,000 primitives. They SHOULD render it at 60 frames per second while playing back on a typical school laptop with integrated graphics, and MAY draw its surfaces up to 0.2 mm from the CAD to do so.

#### Scenario: Straight CAD export

- **GIVEN** a robot widget showing a robot whose model is a 160 MB CAD export of the whole robot
- **WHEN** the user plays back a match
- **THEN** the robot's parts move smoothly, and the camera can be orbited without stutter
