# widget-leds Specification

## Purpose

Review addressable LED colors alongside other recorded or live robot data.

## Requirements

### Requirement: LED strips at the cursor

The LEDs widget SHALL accept string arrays and show each visible binding as a grid of square LEDs scaled to fit the pane. Each element MUST be a case-insensitive `#RRGGBB` color. The widget MUST show the latest sample at or before the cursor, without blending adjacent colors or interpolating between samples.

#### Scenario: Scrub through a color change

- **GIVEN** a strip logs `["#ff0000", "#000000"]` and later logs `["#00FF00"]`
- **WHEN** the cursor moves back from the second sample to between the samples
- **THEN** the single green LED changes to red on the left and black on the right

#### Scenario: Invalid or missing colors

- **WHEN** the current array contains an invalid color, is empty, or has no sample yet
- **THEN** the widget indicates the problem or empty state for that binding and clears its strip
- **AND** other strips continue to show their own colors

#### Scenario: Compare runs

- **GIVEN** two visible sources have the same bound strip
- **THEN** the widget shows both strips in source order with their source line styles and independent LED counts

### Requirement: Wiring layout

Each widget SHALL save its wiring settings with the dashboard. The default layout MUST start at the upper left and fill rows left to right, up to 10 LEDs per row. The column count MUST be a positive integer. Column-major order MUST fill columns first. Users MUST be able to start at any corner. Serpentine wiring MUST reverse the direction of every other row or column. Unused cells MUST stay empty. Changing the layout MUST preserve each LED's buffer index.

#### Scenario: Three sections of a strip

- **GIVEN** a 180-LED strip with 60 columns and serpentine wiring
- **THEN** the first row runs from index 0 to 59, the next from 119 to 60, and the last from 120 to 179, read left to right

#### Scenario: Matrix wired from below

- **GIVEN** a 16-LED panel with 8 columns, column-major order, a lower-right start and serpentine wiring
- **THEN** LED 0 is at the bottom right, LED 1 above it and LED 2 immediately left of LED 1
