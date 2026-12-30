# widget-value Specification

## Purpose

Show one entry at a glance during live operation or playback.

## Requirements

### Requirement: Current value

Value SHALL accept one number, boolean or string. It SHALL show the entry name and fit the latest value at or before the cursor to the pane, with preferred units for numbers and a label for each source when several are visible. Before the first sample it SHALL show "No data". Switching to Value MUST keep only the first compatible binding.

#### Scenario: State between transitions

- **GIVEN** a state changes from STOWED to INTAKING at 3 seconds
- **WHEN** the cursor moves back from 4 seconds to 2 seconds
- **THEN** the widget shows STOWED

### Requirement: Steady decimal places

Value SHALL show every number of an entry with the same decimal places: the most that any of its samples has in the unit shown, after rounding to 6 significant digits. It MUST limit them to two, or to as many as give the entry's largest magnitude three significant digits if that's more. Numbers that round to zero MUST be shown without a minus sign. Decimal places MUST depend on all the entry's samples, not on the cursor.

#### Scenario: Setpoint in half steps

- **GIVEN** an entry has only the values 1.5 and 2
- **WHEN** the cursor moves from the first to the second
- **THEN** the widget shows 1.5, then 2.0

#### Scenario: New decimals while live

- **GIVEN** a live entry has had only whole numbers
- **WHEN** 1.25 arrives
- **THEN** the widget shows 1.25, and earlier values with two decimal places

#### Scenario: Numbers too small for decimals

- **GIVEN** an entry's largest magnitude is below 0.000001
- **WHEN** the widget shows its values
- **THEN** they use scientific notation

### Requirement: Steady sign

When an entry is shown both with and without a minus sign, its digits SHALL stay centered and the same size as the sign appears and disappears. Other entries MUST NOT reserve space for a sign.

#### Scenario: Velocity crosses zero

- **GIVEN** a noisy velocity ranges from -3.2 to 3.2
- **WHEN** it changes from 0.254321 to -0.25
- **THEN** the widget shows 0.25, then -0.25
- **AND** the digits don't move or change size

### Requirement: Driver Station display

For the string entries `/DS:/Dscomm/Display/AnsiText` and `/Dscomm/Display/AnsiText`, Value SHALL reconstruct the display through the cursor in sample order, preserving line breaks, spaces, ANSI styling, cursor movements, clears and partial writes. Other strings MUST remain literal.

#### Scenario: Overwrite part of a screen

- **GIVEN** the display shows a heading and a timer underneath
- **WHEN** a raw write moves the cursor to the timer and updates its digits
- **THEN** the heading remains and the digits change in place
- **AND** seeking back before the write restores the earlier digits
