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

### Requirement: Driver Station display

For the string entries `/DS:/Dscomm/Display/AnsiText` and `/Dscomm/Display/AnsiText`, Value SHALL reconstruct the display through the cursor in sample order, preserving line breaks, spaces, ANSI styling, cursor movements, clears and partial writes. Other strings MUST remain literal.

#### Scenario: Overwrite part of a screen

- **GIVEN** the display shows a heading and a timer underneath
- **WHEN** a raw write moves the cursor to the timer and updates its digits
- **THEN** the heading remains and the digits change in place
- **AND** seeking back before the write restores the earlier digits
