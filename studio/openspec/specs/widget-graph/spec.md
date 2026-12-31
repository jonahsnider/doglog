# widget-graph Specification

## Purpose

Define the graph widget, which plots numeric entries as lines and shows boolean, string, and other discrete entries as colored bands, all over one shared time axis.

## Requirements

### Requirement: Sections

The graph SHALL accept numeric, boolean, string, and Commands v3 scheduler entries and show each in one of three sections, picked as its role: Left axis, Right axis, or Bands. Numeric entries MUST default to the left axis, or to the right axis when their unit's measure differs from the left axis's. Boolean, string, and scheduler entries MUST only be shown as bands, and numeric entries MAY be moved to any section.

#### Scenario: Mixed entries

- **WHEN** the user binds `/Drive/LeftVelocity`, `/Drive/RightVelocity`, and `/Intake/HasGamePiece`
- **THEN** both velocities are plotted as lines on the left axis
- **AND** `/Intake/HasGamePiece` is shown as a row of bands

#### Scenario: Different measures

- **GIVEN** the graph shows `/Drive/VelocityMetersPerSec` on the left axis
- **WHEN** the user binds `/Drive/CurrentAmps`
- **THEN** `/Drive/CurrentAmps` is plotted on the right axis

### Requirement: Move entries between sections

Users SHALL be able to move an entry to another section by dragging it there, or from its context menu. Like splitting a pane, dragging one of the graph's entries, or another entry over the graph, MUST cover the graph with labeled zones for the sections the entry fits in: the left and right halves for the axes, and the bands at the bottom.

#### Scenario: Drag to the right axis

- **GIVEN** the graph shows `/Drive/Velocity` and `/Drive/Current` on the left axis
- **WHEN** the user drags `/Drive/Current` from the legend
- **THEN** Left axis, Right axis, and Bands zones cover the graph
- **WHEN** the user drops it on the right half
- **THEN** `/Drive/Current` is plotted on the right axis

#### Scenario: Strings only go in bands

- **WHEN** the user drags a string entry over the graph
- **THEN** a single Bands zone covers the graph

### Requirement: Lines

The graph SHALL draw each numeric entry as a step line that holds each value until the next sample, matching the values shown at the cursor, and MUST hold the last value until the end of the source, except across time a live session was disconnected, where the line breaks.

#### Scenario: Value logged on change

- **GIVEN** `/Arm/Setpoint` is 0 at 0 s and 100 at 5 s
- **THEN** the line stays at 0 until 5 s, then jumps to 100

### Requirement: Dense and sparse lines

Where many samples fall in one pixel column, the line SHALL span their minimum and maximum, so short spikes stay visible at any zoom. When zoomed in until samples are at least 16 px apart, each sample MUST be marked with a dot, so held values can be told apart from logged ones.

#### Scenario: Spike while zoomed out

- **GIVEN** a full match is shown and `/Drive/Current` spikes for one sample
- **THEN** the spike is drawn

#### Scenario: Zoomed in

- **WHEN** the user zooms in until samples are far apart
- **THEN** each logged sample has a dot
- **AND** dots stay on their lines as either y-axis adjusts during zooming or panning

### Requirement: Bands

Each non-scheduler entry in Bands SHALL show its name above a row with a band per period of unchanged value, labeled with the value when it fits. Bands MUST NOT mark individual samples. Hovering a band SHALL show its value, time range, and a swatch matching the band color. Where a value changes more than once within a pixel, the band MUST be hatched in a neutral color and the tooltip MUST show a change count instead of a value or swatch.

#### Scenario: Enum-like string entry

- **GIVEN** the graph shows `/Arm/State` with values `STOWED`, `INTAKING`, and `SCORING`
- **THEN** each distinct value has its own color
- **AND** hovering `SCORING` shows a swatch matching the `SCORING` band

#### Scenario: Fast changes while zoomed out

- **GIVEN** `/Vision/HasTarget` flickers 12 times within one pixel
- **THEN** that pixel is hatched, and hovering it says "12 changes"

#### Scenario: Narrow boolean band

- **GIVEN** `/Intake/HasGamePiece` is true for a band too narrow to fit "true"
- **THEN** the band is labeled "t"

### Requirement: Band colors

String values SHALL use Astryx's categorical data colors in order. True uses the success color, and false uses Astryx's data neutral. Command bands SHALL use a darker shade in dark mode so labels and connectors stay legible across bands and gaps. Other band colors MUST share one lightness that keeps black value labels readable on every band in both light and dark variants, and MUST be the same in every preset.

#### Scenario: String values

- **GIVEN** the graph shows `/Arm/State`
- **WHEN** it shows its first two values
- **THEN** the first value's bands are a light blue and the second's a light orange

### Requirement: Layout

The graph SHALL show a legend at the top, with left axis entries on the left and right axis entries on the right, each side wrapping within up to half the width, then the plot, then the band rows, and a time axis at the bottom labeled like the timeline. Gridlines MUST be faint, with a stronger line at zero, and the first and last time labels MUST NOT be cut off. The plot MUST be left out when no entries are plotted, and the band rows when there are none.

#### Scenario: Only band rows

- **GIVEN** the graph only shows boolean entries
- **THEN** it shows their bands and the time axis without a plot

### Requirement: Empty plot

When none of a graph's entries has data, the graph SHALL draw its plot with faint gridlines and no axis labels, and "No data" and why centered over it. The time axis MUST NOT show its labels or robot mode strip until the graph has data. The empty plot MUST NOT show a crosshair cursor or respond to gestures for zooming, panning, seeking, or measuring.

#### Scenario: Graph before a log is open

- **GIVEN** a graph bound to `/Arm/Angle` and no open source
- **THEN** the plot shows gridlines without labels and "No data" in its center

#### Scenario: Missing entry with a log open

- **GIVEN** a log is open but has none of the graph's bound entries
- **WHEN** the user scrolls over its plot or drags its y-axis
- **THEN** the shared time range and the y-axis range stay unchanged

### Requirement: Graph controls in the empty state

The graph's **No entries** message SHALL show a short guide to seeking, measuring, panning, and zooming below the instructions for adding entries, without requiring the user to open it. The guide MUST NOT appear in the pane menu or when the graph has any bound entries, even if the current source has no data for them. The native apps MUST NOT show the guide, since it describes mouse and keyboard controls.

#### Scenario: Learn the controls before adding an entry

- **GIVEN** a graph with no bound entries, on the web or in the desktop app
- **THEN** the **No entries** message shows how to seek, measure a range, pan, and zoom without any interaction

#### Scenario: Empty graph in a native app

- **GIVEN** a graph with no bound entries in the iOS or Android app
- **THEN** the **No entries** message shows no mouse or keyboard controls

#### Scenario: Add the first entry

- **GIVEN** a graph showing the **No entries** message
- **WHEN** the user adds an entry
- **THEN** the guide is no longer shown

### Requirement: Fade hidden lines

Hiding or showing a plotted entry SHALL fade its line out or in, instantly when the system is set to reduce motion. A hidden line's axis MUST ease to fit its other lines while the line fades out. When no other line on the axis has data in view, the hidden line MUST stay in place until it has faded out.

#### Scenario: Hide a line

- **WHEN** the user hides `/Drive/Velocity` from its swatch
- **THEN** its line fades out instead of disappearing at once
- **AND** its axis eases to fit the lines still shown at the same time

#### Scenario: Hide the only line on an axis

- **GIVEN** `/Drive/Velocity` is the only line shown on its axis
- **WHEN** the user hides it
- **THEN** its line fades out without moving

### Requirement: Highlight a line from the legend

Hovering a shown entry in the legend with a mouse SHALL fade the other plotted lines, and the marks where they cross the hovered time, to faint after a short delay, so passing over the legend on the way to the plot doesn't flash it. Moving to another entry MUST switch the highlight right away, and leaving the legend MUST fade the lines back in. Hovering a hidden entry MUST NOT fade the others.

#### Scenario: Hover an entry

- **GIVEN** the graph plots `/Drive/Velocity` and `/Arm/Angle`
- **WHEN** the user rests the pointer on `/Arm/Angle` in the legend
- **THEN** the `/Drive/Velocity` line fades to faint while `/Arm/Angle` stays as it was
- **WHEN** the pointer leaves the legend
- **THEN** the `/Drive/Velocity` line fades back in

### Requirement: Remove a graph entry

Each axis legend SHALL use the shared legend remove buttons. Band labels SHALL offer the same removal behavior, keeping the button within the label.

#### Scenario: Remove a single line

- **GIVEN** the same entry on both axes
- **WHEN** the user clicks the remove button on the right axis entry
- **THEN** only the left axis entry remains

#### Scenario: Remove a band while editing

- **WHEN** the user starts editing the graph's entries and clicks a band's remove button
- **THEN** the band disappears and editing continues

### Requirement: Long legends

When the wrapped legend would take more than 30% of the graph's height, it SHALL collapse to a button showing the number of plotted entries. The button MUST open and close a scrollable legend over the plot with the same entry names and controls. When the rows fit again, the graph MUST show the legend inline unless the user manually collapsed it.

#### Scenario: Resize a graph with several entries

- **GIVEN** a graph showing eight entries in its legend
- **WHEN** the pane narrows until the wrapped rows exceed 30% of its height
- **THEN** the graph shows an "8 entries" button in place of the rows
- **WHEN** the user opens the legend and hides the last entry with its swatch
- **THEN** the line disappears and the entry stays in the legend
- **WHEN** the pane widens enough for the rows to fit
- **THEN** the legend appears inline with the last swatch still hollow

### Requirement: Preview a collapsed legend

Resting the mouse on the button for 200 ms SHALL preview the legend. The preview MUST close 150 ms after the mouse leaves both the button and the legend, unless the user returns, has keyboard focus inside, is dragging an entry, or has a menu or color picker open. Clicking or tapping the button MUST pin the legend open, including during a preview. Clicking again or pressing Escape MUST close it.

#### Scenario: Inspect an entry briefly

- **WHEN** the pointer passes over the button on the way to the plot
- **THEN** the legend stays collapsed
- **WHEN** the user rests the pointer on the button, then moves to an entry and opens its color picker
- **THEN** the preview stays open while the user picks a color
- **WHEN** the user closes the picker and moves away
- **THEN** the preview closes

#### Scenario: Pin the preview

- **WHEN** the user clicks the button while previewing the legend and moves away
- **THEN** the legend stays open
- **WHEN** the user presses Escape
- **THEN** the legend collapses

### Requirement: Short legend names

The legend SHALL shorten names that don't fit like long names in other legends, telling each entry apart from every plotted entry, including those on the other axis. The legend MUST NOT show roles.

#### Scenario: Room for full names

- **GIVEN** a wide graph plotting `/Robot/Drive/LeftVelocity` and `/Robot/Arm/Velocity`
- **THEN** the legend shows `/R/Drive/LeftVelocity` and `/R/Arm/Velocity`

#### Scenario: Siblings

- **GIVEN** a narrow graph plotting `/Robot/Drive/LeftVelocity` and `/Robot/Arm/Velocity`
- **THEN** the legend shows `/R/D/LeftVelocity` and `/R/A/Velocity`

#### Scenario: Segments that shorten the same

- **GIVEN** a narrow graph plotting `/Robot/Swerve/Speed` and `/Robot/Shooter/Angle`
- **THEN** the legend shows `/R/Swerve/Speed` and `/R/Shooter/Angle`

### Requirement: Hover tooltip

Hovering the graph SHALL show a tooltip diagonally off the pointer, toward the middle of the graph, with the hovered time, the robot's mode then, and each plotted entry's value at that time with its unit, and SHALL mark where each line crosses the hovered time. The legend MUST only name the entries. The tooltip MUST only switch sides of the pointer once it's well past the middle of the graph, so it doesn't flip back and forth there.

#### Scenario: Hover

- **WHEN** the user hovers the graph at 12 s during teleop
- **THEN** a tooltip shows the time `0:12.00`, the mode `Teleop`, and each plotted entry's value at 12 s
- **AND** each line is marked where it crosses 12 s

#### Scenario: Move the tooltip off a line

- **GIVEN** the tooltip covers part of a line
- **WHEN** the user moves the pointer down
- **THEN** the tooltip moves down with the pointer

### Requirement: Pinned value changes

While the tooltip is pinned and the pointer hovers a different time, the tooltip SHALL also show each line's signed change from the cursor to the hovered time, using the same units and angle wrapping as drag measurements. It MUST show a dash for missing comparisons.

#### Scenario: Compare values with the pinned cursor

- **GIVEN** the user pinned the tooltip at 12 s when the speed was 3,000 rpm
- **WHEN** the user hovers the same graph at 10 s when the speed was 2,500 rpm
- **THEN** the tooltip shows 2,500 rpm and a change of -500 rpm

### Requirement: Time offset from the cursor

The hovered graph SHALL draw a bracket between the global cursor and the hover line with the signed time offset. When the cursor is out of view, the bracket MUST run open-ended to the plot's edge on its side. The bracket MUST be hidden when the lines meet or a drag measurement is shown. The tooltip MUST NOT repeat the offset. Both the offset and drag measurement duration SHALL display seconds below a minute and minutes and seconds once rounded to a minute or more.

#### Scenario: Compare a hovered time with the cursor

- **GIVEN** the global cursor is at 10.5 s
- **WHEN** the user hovers the graph at 12 s
- **THEN** a bracket between the two lines in the graph is labeled `+1.50 s`

#### Scenario: Cursor scrolled out of view

- **GIVEN** the global cursor is at 10 s and the graph shows 20 s to 30 s
- **WHEN** the user hovers the graph at 25 s
- **THEN** a bracket from the graph's left edge to the hover line, open at the left, is labeled `+15.00 s`

### Requirement: Loop count

The cursor offset and drag measurement SHALL show about how many robot loops they span after their duration, counted as the samples after the earlier time up to the later one of the visible line logged most often across them. The count MUST be left out when it's over 100.

#### Scenario: Count loops between close times

- **GIVEN** `/Arm/Angle` is logged every 20 ms and the global cursor is on one of its samples
- **WHEN** the user hovers the graph on the third sample after it
- **THEN** the bracket shows both `+0.060 s` and `3 loops`

### Requirement: Tooltip placement

The graph's tooltip SHALL be drawn over other panes rather than cut off at the graph's pane, and MUST stay within the window, covering the pointer if it has to. It MUST NOT show while the graph's pane is hidden by another zoomed pane.

#### Scenario: Narrow pane

- **GIVEN** a graph in a pane narrower than its tooltip
- **WHEN** the user hovers it
- **THEN** the whole tooltip shows, over the panes beside it

#### Scenario: Zoom another pane

- **GIVEN** the graph's tooltip is kept shown at the cursor
- **WHEN** the user zooms another pane
- **THEN** no tooltip shows until the graph's pane is restored

### Requirement: Robot mode

In the native apps, graphs and histograms SHALL keep time labels on their axes and show robot mode only on the full-log scrubber. On desktop and web, the graph SHALL show the robot's mode along the top of its time axis, in the timeline's colors, with the spans the timeline compresses hatched like on the timeline. Hovering the time axis MUST show the hovered mode's tooltip like the timeline's, without its shifts or alerts.

#### Scenario: Autonomous period on desktop and web

- **GIVEN** a log where the robot was in autonomous from 2 s to 17 s
- **THEN** the time axis is marked in the autonomous color from 2 s to 17 s

#### Scenario: Hover a mode

- **GIVEN** a log where the robot was in autonomous from 2 s to 17 s
- **WHEN** the user hovers the graph's time axis at 10 s
- **THEN** a tooltip names Autonomous, with how far into it 10 s is and its time range

### Requirement: Cursor and seeking

The graph SHALL draw the global cursor as a vertical line across the plot and bands. Clicking without dragging MUST move the cursor there and keep the tooltip shown at the cursor, and clicking again MUST stop showing it. The kept tooltip MUST be hidden while another graph or the timeline is hovered. Hovering or clicking within a few pixels of the cursor MUST snap to it.

#### Scenario: Click to seek

- **WHEN** the user clicks the graph at 12 s, then moves the pointer away
- **THEN** the global cursor moves to 12 s
- **AND** the tooltip stays shown at 12 s

#### Scenario: Hover another graph

- **GIVEN** the user clicked the first of two graphs at 12 s
- **WHEN** the user hovers the second graph
- **THEN** only the second graph's tooltip shows

### Requirement: Shared hover

Hovering a graph SHALL show a line at the hovered time in every other graph and on the timeline, and hovering the timeline SHALL show it in every graph.

#### Scenario: Two graphs

- **GIVEN** two graphs
- **WHEN** the user hovers the first at 12 s
- **THEN** the second graph and the timeline mark 12 s

### Requirement: Shared time range

All graphs SHALL show the same time range. A log opened as the window's only source MUST start showing its whole range, and while the cursor follows the live session, graphs MUST show its newest 30 seconds, scrolling as data arrives. Adding, closing, hiding, or showing a source MUST keep how much time is shown, around the cursor, or ending at the newest data while following live. The range MUST NOT be saved, so it's reset when Studio is reopened.

#### Scenario: Zoom one graph

- **GIVEN** two graphs
- **WHEN** the user zooms the first
- **THEN** the second shows the same time range

#### Scenario: Add a log while following live

- **GIVEN** graphs show the newest 10 seconds of the live session
- **WHEN** the user opens `reference.wpilog`
- **THEN** graphs still show the newest 10 seconds, with `reference.wpilog` drawn dashed

#### Scenario: Clear the live session with a log open

- **GIVEN** graphs are zoomed in and a log is open beside the live session
- **WHEN** the user clears the live session
- **THEN** the graphs keep their zoom around the cursor, within the log's range
- **AND** seeking in the log within the graph window moves the cursor without moving the graph window or its highlight on the timeline

### Requirement: Seeking outside the range

Moving the cursor outside the range graphs show, such as by clicking the timeline or jumping to a section, SHALL pan it to center the cursor, keeping how much time is shown. Moving the cursor within the range, and playback moving it past the range, MUST NOT move it.

#### Scenario: Seek outside the range

- **GIVEN** graphs show 0:30 to 0:40 of a log
- **WHEN** the user clicks the timeline at 2:00
- **THEN** graphs show 1:55 to 2:05
- **WHEN** the user clicks the timeline at 2:03
- **THEN** graphs still show 1:55 to 2:05

### Requirement: Zoom and pan

Scrolling vertically or pinching SHALL zoom the time axis toward the pointer, and scrolling sideways or dragging with Shift held MUST pan it. Whether a scroll pans or zooms MUST follow its recent direction, so a mostly sideways swipe never zooms, and turning it switches without lifting. Holding Shift while scrolling, or scrolling over a y-axis, MUST zoom that y-axis instead. Zooming MUST stop at the whole range of the visible sources and at 1 ms.

#### Scenario: Slightly diagonal swipe

- **WHEN** the user swipes mostly sideways on a trackpad
- **THEN** the graph pans without zooming
- **WHEN** the user turns the swipe to vertical without lifting
- **THEN** the graph zooms

### Requirement: Middle-drag to pan

Dragging the plot or bands with the middle mouse button SHALL pan the time axis, like dragging with Shift held. Middle-dragging over a band MUST NOT remove it like middle-clicking it does, and a middle-click without dragging MUST NOT seek.

#### Scenario: Middle-drag over a band

- **GIVEN** a graph with a band for `/Robot/Mode`
- **WHEN** the user drags left across the band with the middle mouse button
- **THEN** the graph pans later in time
- **AND** the band stays on the graph

### Requirement: Following live data

While following a live source, the graph SHALL keep the newest data at its right edge. Zooming MUST change how much time is shown while still following, and panning back in time MUST stop following.

#### Scenario: Pan while following

- **GIVEN** a live source is being followed
- **WHEN** the user scrolls the graph back in time
- **THEN** the graph shows earlier data and the timeline stops following

### Requirement: Y-axis range

Each y-axis SHALL fit the data in view, but MUST NOT span less than 5% of its entries' range across the whole source, so noise in a quiet stretch doesn't fill the graph. Changes to the range MUST ease over about 200 ms, instantly when the system reduces motion. Zooming or panning an axis keeps its range fixed until the view is reset. Zooming an axis MUST stop at 100 times the range that fits its data, and at a thousandth of it or where its labels would repeat, whichever is wider.

#### Scenario: Zoom an axis far out

- **GIVEN** the left axis fits `/Arm/Angle` between 10° and 20°
- **WHEN** the user keeps scrolling over the left axis to zoom out
- **THEN** it stops zooming out once it spans about 1000°

#### Scenario: Reset view

- **GIVEN** the user zoomed a graph's time and y-axes
- **WHEN** the user picks **Reset view** next to **Change widget** in the graph's pane menu or context menu
- **THEN** the y-axes fit the data in view again
- **AND** all graphs show the whole log, or the newest 30 seconds of a live source

#### Scenario: Quiet stretch

- **GIVEN** `/Shooter/Velocity` stays within 0.001 of 0 for a while, then reaches 3000
- **WHEN** the user zooms into the quiet stretch
- **THEN** the left axis spans at least 150 and the line looks flat

#### Scenario: Fit to view

- **WHEN** the user zooms into a period where `/Arm/Angle` stays between 10° and 20°
- **THEN** the left axis spans about 10° to 20°

### Requirement: Range measurement

Dragging SHALL select a time range, labeled with its duration, the loops it spans, and each plotted entry's change across it. Pressing Esc or clicking MUST clear it.

#### Scenario: Measure a change

- **WHEN** the user drags from 2 s to 3.5 s
- **THEN** the range is labeled 1.50 s
- **AND** with how much each entry changed from 2 s to 3.5 s

### Requirement: Units on axes

Each y-axis SHALL show the display unit of its first available entry. Compatible entries MUST share that unit. Each quantity uses its [preferred unit](../settings/spec.md#requirement-preferred-units) including automatic defaults, or the logged unit for "As logged". Distances sharing an axis with pose coordinates MUST use meters. Display conversions MUST leave samples and formula inputs unchanged.

#### Scenario: Converted units

- **GIVEN** the user chose "As logged" for angles and the left axis shows `/Arm/AngleRadians`
- **WHEN** the user binds `/Wrist/AngleDegrees` to the left axis
- **THEN** `/Wrist/AngleDegrees` is plotted in radians and the axis is labeled `rad`

#### Scenario: Pose with a preferred angle

- **GIVEN** the user prefers feet and degrees
- **WHEN** the user plots a pose's x coordinate and heading on separate axes
- **THEN** the axes show meters and degrees

### Requirement: Angle wrapping

Each graph SHALL save a Wrap angles option, off by default. It MUST fold each recognized angle line on either axis into one turn centered on zero or starting at zero, including the lower bound and excluding the upper bound. The bounds MUST follow the display unit. Wrapping treats each sample independently, without unwrapping or accumulating turns. Other quantities, unknown units, bands and logged samples MUST stay unchanged.

#### Scenario: Compare a multi-turn measurement to a bounded target

- **GIVEN** a measurement of 405 degrees and a target of π/4 radians
- **WHEN** the user selects −180° to 180° with degrees as the display unit
- **THEN** both lines and their tooltip values agree at 45 degrees

### Requirement: Wrapped angle display

The plot, hover markers and tooltip SHALL use the wrapped values. Steps greater than half a turn in the displayed values MUST break at the new sample, even when thinned. Range measurements MUST show the shortest signed difference between endpoints. Wrapped lines MUST use one turn as the reference span for the minimum automatic axis range.

#### Scenario: Cross zero in a positive range

- **GIVEN** a graph showing angles from zero up to one rotation
- **WHEN** adjacent samples advance from 0.99 to 1.01 rotations
- **THEN** the line resumes at 0.01 without a vertical stroke across the plot
- **AND** measuring across the samples shows a change of +0.02 rotations

### Requirement: Command runs

The graph SHALL show each Commands v3 run as a band on every required mechanism's row and ignore queued commands. Commands without requirements share a separate group. Overlaps use adjacent lanes with one label per mechanism group. Hovering a run SHALL show its name, run ID, parent ID when present, time range, and observed duration. With snapshots alone, a run starts at its first observation and ends at the first snapshot where it is absent. The graph MUST NOT infer why a command stopped.

#### Scenario: Narrow command band

- **WHEN** a command name is too wide for its band
- **THEN** the band shows a prefix with an ellipsis when both fit

#### Scenario: Command still present in the latest snapshot

- **WHEN** the user hovers a run without an observed stop
- **THEN** the range ends with "Now" for a connected live source, "End of log" for a loaded log, or the last observed time otherwise
- **AND** the duration counts only through the last observation

#### Scenario: Consecutive runs with the same name

- **WHEN** one run replaces another of the same name in the next snapshot
- **THEN** the graph shows separate bands meeting at that snapshot's time

#### Scenario: A command takes over two mechanisms

- **WHEN** a command requires both the drive and the arm
- **THEN** its band appears in both rows with the same color, run ID, and time range

#### Scenario: Commands started by another command

- **WHEN** a child command starts while its parent is visible and both bands have room for a connector
- **THEN** an arrow connects the parent band to the child at the child's start time

### Requirement: Command lifecycle events

The graph SHALL merge the scheduler's optional `/Events` batches from the same source by run ID, use their event times, and show recorded completion, cancellation, error, or interruption in the tooltip. An interruption SHALL include the interrupting command's name and its ID when available.

#### Scenario: A command finishes between snapshots

- **WHEN** a batch contains a command's first mount and completion between two scheduler snapshots
- **THEN** the graph shows a hoverable band for that run with its observed duration and outcome

#### Scenario: A command interrupts another

- **WHEN** a scheduler reports an interruption followed by cancellation of the same run
- **THEN** the run has one outcome identifying the interrupting command

### Requirement: Related commands

Hovering a command band SHALL dim unrelated command runs in that scheduler, keeping every copy of the hovered run, its ancestors and its descendants highlighted. Highlighted bands SHALL show the run ID after the command name when both fit.

#### Scenario: Inspecting one branch

- **WHEN** a user hovers a child with a sibling
- **THEN** its parent stays bright and the sibling dims
- **AND** leaving the bands restores every run
