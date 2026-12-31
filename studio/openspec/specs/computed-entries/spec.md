# computed-entries Specification

## Purpose

Define computed entries: numeric, boolean, or struct entries whose values Studio calculates from other entries with a formula that robot code logs, ex. acceleration from velocity, a tracking error from a setpoint and a measurement, or whether a mechanism is at its target. Computed entries are shown, bound, and converted like logged entries, so every widget works with them. Formulas use the `@team581/log-formula` language, which defines their syntax, functions, and units.

## Requirements

### Requirement: Computed entries from logged formulas

A string entry with `doglog.formula` metadata of `1` SHALL be shown as a computed entry with the same name, whose values are calculated from its formula. A computed entry MUST be listed in the entry browser, searched, dragged, and bound like a logged entry of its kind, and its type icon MUST mark it as computed. Hovering the icon MUST show the formula. When the formula entry was logged more than once, its latest formula MUST be used for the whole source.

#### Scenario: Acceleration from velocity

- **GIVEN** a log has `/Drive/Velocity` and a string entry `/Drive/Accel` with `doglog.formula` metadata and the formula `derivative(Drive.Velocity)`
- **THEN** the entry browser lists `/Drive/Accel` as a computed numeric entry
- **WHEN** the user drags `/Drive/Accel` onto a graph
- **THEN** the graph plots the velocity's rate of change

#### Scenario: The formula changes

- **GIVEN** `/Drive/Accel` was logged with one formula at 2 s and a different one at 60 s
- **THEN** every value of `/Drive/Accel` is calculated with the formula logged at 60 s

### Requirement: Paths relative to where robot code publishes

A path in a formula SHALL name the entry with that name. When there isn't one, Studio MUST look for the path under each folder the formula entry is in, outermost first, since robot code logs keys relative to where its telemetry is published.

#### Scenario: Telemetry published under a folder

- **GIVEN** a live session has `/Telemetry/Formulas/One`, `/Telemetry/Formulas/Two`, and `/Telemetry/Formulas/Three` with the formula `Formulas.One + Formulas.Two`
- **THEN** `/Telemetry/Formulas/Three` is calculated from `/Telemetry/Formulas/One` and `/Telemetry/Formulas/Two`

### Requirement: Boolean computed entries

A computed entry whose formula's result is true or false, ex. a comparison, SHALL be a boolean entry, and logged boolean entries MAY be its inputs. When its result is missing, ex. while an input is `NaN`, it MUST have no sample then, so its previous value is shown until the next one.

#### Scenario: At target

- **GIVEN** `/Arm/AtTarget` has the formula `near(Arm.Position, Arm.Target, 1[in]) && Intake.HasPiece` where `/Intake/HasPiece` is a logged boolean
- **THEN** the entry browser lists `/Arm/AtTarget` as a computed boolean entry
- **AND** it's true only while the arm is within 1 in of its target and the intake has a piece

### Requirement: Struct computed entries

A computed entry whose formula's result is a struct, ex. `Pose2d(Drive.X, Drive.Y, Gyro.Yaw[deg])`, SHALL be an entry of that struct's type, so widgets take it like a logged one. Its fields MUST be in the struct's units, converted from its inputs'. When a field is missing, ex. while an input is `NaN`, it MUST have no sample then, so its previous value is shown until the next one.

#### Scenario: Pose from numbers

- **GIVEN** `/Drive/Pose` has the formula `Pose2d(Drive.X, Drive.Y, Gyro.Yaw[deg])` where `/Drive/X` and `/Drive/Y` have unit metadata `m`
- **THEN** the entry browser lists `/Drive/Pose` as a computed `Pose2d`
- **WHEN** the user drags `/Drive/Pose` onto a field
- **THEN** it's drawn as the robot, turned by `/Gyro/Yaw` in degrees

### Requirement: Values follow their inputs

A computed entry SHALL have a value at each time any of its inputs was logged, starting once every input has been logged. Between their own samples, inputs MUST hold their latest value. A computed entry MUST NOT have values before all of its inputs have one.

#### Scenario: Inputs logged at different times

- **GIVEN** `/Shooter/Error` has the formula `Shooter.Target - Shooter.Measured`
- **AND** `/Shooter/Target` was logged as 3000 at 1 s, and `/Shooter/Measured` as 2900 at 1.5 s and 2950 at 2 s
- **THEN** `/Shooter/Error` has 100 at 1.5 s and 50 at 2 s, and no value before 1.5 s

### Requirement: Changes over time

Functions of change over time, `derivative` and `integral`, SHALL use the time between samples. `integral` MUST add each value times the time until the input's next sample, and `derivative` MUST be the change since the previous sample divided by the time between them. Both MUST start over after a gap: a disconnect in a live session or recording, or a period longer than 0.5 s with no samples of the input.

#### Scenario: Integral of a held value

- **GIVEN** `/Drive/Distance` has the formula `integral(Drive.Speed)`
- **AND** `/Drive/Speed` was logged as 2 m/s at 0 s, 0.02 s, and 0.04 s
- **THEN** `/Drive/Distance` is 0 m at 0 s, 0.04 m at 0.02 s, and 0.08 m at 0.04 s

#### Scenario: Gap in a live session

- **GIVEN** `/Drive/Distance` has the formula `integral(Drive.Speed)` in a live session
- **WHEN** the connection drops for 10 s while the robot is moving and then reconnects
- **THEN** `/Drive/Distance` starts over from 0 after the gap instead of adding the 10 s

### Requirement: Aggregates over time

`avg_over_time`, `min_over_time`, and `max_over_time` SHALL use every value since the first, or with a window, the values held during the last `window` of time, and have no value until a full window has passed. A value MUST count until the input's next sample however long that takes, so inputs logged only when they change work. Disconnects MUST NOT count, and MUST NOT start these functions over.

#### Scenario: Lowest value over a window

- **GIVEN** `/Battery/Low` has the formula `min_over_time(Battery.Voltage, 150[ms])`
- **AND** `/Battery/Voltage` was logged as 12, 9, 11, 12, and 12.5 V at 0, 0.1, 0.2, 0.3, and 0.4 s
- **THEN** `/Battery/Low` has no value at 0 s and 0.1 s, and is 9 V at 0.2 s and 0.3 s and 11 V at 0.4 s

#### Scenario: Moving average over a window

- **GIVEN** `/Drive/AvgSpeed` has the formula `avg_over_time(Drive.Speed, 150[ms])`
- **AND** `/Drive/Speed` was logged as 1, 3, 5, and 0 m/s at 0, 0.1, 0.2, and 0.3 s
- **THEN** `/Drive/AvgSpeed` has no value at 0 s and 0.1 s, and is about 2.33 m/s at 0.2 s and 4.33 m/s at 0.3 s

### Requirement: Averages weighted by time

`avg_over_time` SHALL weight each value by the time until the input's next sample, so values logged more often don't count more. It MUST average true or false values as 1 and 0, giving the fraction of the time they were true.

#### Scenario: Average of unevenly logged values

- **GIVEN** `/Drive/AvgSpeed` has the formula `avg_over_time(Drive.Speed)`
- **AND** `/Drive/Speed` was logged as 1 m/s at 0 s, 3 m/s at 0.1 s, and 0 m/s at 0.4 s
- **THEN** `/Drive/AvgSpeed` is 2.5 m/s at 0.4 s

#### Scenario: Fraction of time a boolean was true

- **GIVEN** `/DS/AutoFraction` has the formula `avg_over_time(DS.autonomous)`
- **AND** `/DS/autonomous` was logged once a second, true at 0 s and 1 s and false from 2 s
- **THEN** `/DS/AutoFraction` is 1 at 2 s, about 0.67 at 3 s, and 0.5 at 4 s

### Requirement: String inputs

Logged string entries, ex. a state machine's state, MAY be a formula's inputs. They SHALL only be compared with text in double quotes or other string entries using `==`, `!=`, and `in`, chosen with `? :`, or checked with `contains`, `starts_with`, and `ends_with`, all matching exactly, including case.

#### Scenario: Comparing a state

- **GIVEN** `/Shooter/Scoring` has the formula `Shooter.State == "SCORE"` where `/Shooter/State` is a logged string
- **AND** `/Shooter/State` was logged as `IDLE`, `SCORE`, then `IDLE`
- **THEN** `/Shooter/Scoring` is false, true, then false

#### Scenario: Matching part of a state

- **GIVEN** `/Shooter/AnyScore` has the formula `starts_with(Shooter.State, "SCORE_")` where `/Shooter/State` is a logged string
- **AND** `/Shooter/State` was logged as `SCORE_HIGH`, `IDLE`, then `SCORE_LOW`
- **THEN** `/Shooter/AnyScore` is true, false, then true

### Requirement: Conditions over time

`count(condition)` SHALL be how many times a true or false value became true, counting a true first value. `time(condition)` SHALL be the seconds it was true the latest time, counting up while it's true and keeping that length after it ends, and `total_time(condition)` SHALL be the seconds it was true since the start.

#### Scenario: Counting events

- **GIVEN** `/Intake/Pieces` has the formula `count(Intake.HasPiece)`
- **AND** `/Intake/HasPiece` was logged as true, false, true, false, and true
- **THEN** `/Intake/Pieces` is 1, 1, 2, 2, and 3

#### Scenario: How long each time took

- **GIVEN** `/Shooter/ScoreTime` has the formula `time(Shooter.State == "SCORE")`
- **AND** `/Shooter/State` was logged as `SCORE` at 0.5 s, `IDLE` at 1.3 s, `SCORE` at 2 s, and `IDLE` at 2.2 s
- **THEN** `/Shooter/ScoreTime` is 0 at 0.5 s, 0.8 s at 1.3 s, 0 at 2 s, and 0.2 s at 2.2 s

#### Scenario: Total time

- **GIVEN** `/Shooter/ScoringTotal` has the formula `total_time(Shooter.State == "SCORE")` with the same `/Shooter/State`
- **THEN** `/Shooter/ScoringTotal` is 0.8 s at 2 s and 1 s at 2.2 s

### Requirement: Conditions across gaps

`count`, `time`, and `total_time` MUST count a value until the input's next sample however long that takes, so inputs logged only when they change work. Disconnects MUST NOT count, and MUST NOT start these functions over, so a condition that's true on both sides of one isn't counted again.

#### Scenario: Enabled across a disconnect

- **GIVEN** `/DS/EnabledTime` has the formula `time(DS.enabled)`
- **AND** `/DS/enabled` was logged true at 0 s, 1 s, and 2 s, with a disconnect from 1.2 s to 1.5 s
- **THEN** `/DS/EnabledTime` is 1 s at 1 s and 2 s, since the time until the disconnect isn't counted after it

### Requirement: Undefined results

When a formula's result is undefined, ex. dividing by zero, the computed entry's value at that time SHALL be `NaN` instead of `0` or its previous value. Graphs MUST break the line at any value that isn't finite, logged or computed, until the next value.

#### Scenario: Division by zero

- **GIVEN** `/Drive/Ratio` has the formula `Drive.A / Drive.B`
- **WHEN** `/Drive/B` is 0 from 4 s to 5 s
- **THEN** a graph of `/Drive/Ratio` has a break from 4 s to 5 s

#### Scenario: A conditional avoids the undefined value

- **GIVEN** `/Drive/Ratio` has the formula `Drive.B != 0 ? Drive.A / Drive.B : 0`
- **WHEN** `/Drive/B` is 0 from 4 s to 5 s
- **THEN** `/Drive/Ratio` is 0 from 4 s to 5 s, without a break

### Requirement: Units of computed entries

A computed entry's unit SHALL be its formula entry's `unit` metadata when it has one, and otherwise the unit of its formula's result. Inputs MUST have the unit the entry-units spec infers for them, unless the formula names one. Studio MUST convert inputs before calculating, so formulas mixing units of the same measure are correct.

#### Scenario: Meters and inches

- **GIVEN** `/Arm/Error` has the formula `abs(Arm.Position - Arm.Target) - 2[in]` and unit metadata `in`
- **AND** `/Arm/Position` and `/Arm/Target` have unit metadata `m`
- **WHEN** `/Arm/Position` is 1 m and `/Arm/Target` is 0.9 m
- **THEN** `/Arm/Error` is about 1.94 in

#### Scenario: Unit from the formula

- **GIVEN** `/Drive/Accel` has the formula `derivative(Drive.Velocity)` and no unit metadata
- **AND** `/Drive/Velocity` has unit metadata `m/s`
- **THEN** `/Drive/Accel` is in `m/s^2`

#### Scenario: Unit named in the formula

- **GIVEN** `/Drive/Spin` has the formula `unwrap(Gyro.Yaw[deg])`
- **AND** `/Gyro/Yaw` has no unit metadata
- **THEN** `/Gyro/Yaw` is read as degrees

### Requirement: Rounding computed entries

`floor`, `ceil`, and `round` MUST round in the argument's unit before converting to the output unit. `round(x, decimals?)` MUST round halves away from zero. The number of decimal places MUST default to zero. If supplied, it MUST be a constant nonnegative integer without a unit.

#### Scenario: Round centimeters before converting to meters

- **GIVEN** `Drive.X` has unit `cm` and value `150.45`
- **WHEN** a computed entry uses `round(Drive.X, 1)` with output unit `m`
- **THEN** its value is `1.505` m

### Requirement: Invalid formulas

A computed entry whose formula isn't valid SHALL be listed with no values, and its type icon MUST show it has an error, with the error in its tooltip. Formulas MUST be invalid when they don't parse, call a function Studio doesn't have, combine units of different measures, or use an angle function on an input whose unit isn't known.

#### Scenario: Units that don't combine

- **GIVEN** `/Bad/Sum` has the formula `Drive.X + Drive.Time` where `/Drive/X` has unit metadata `m` and `/Drive/Time` has `s`
- **THEN** `/Bad/Sum` has no values
- **AND** its tooltip says length and time can't be added

#### Scenario: Unknown function

- **GIVEN** `/Drive/Smooth` has the formula `smooth(Drive.Velocity)`
- **THEN** its tooltip says `smooth` isn't a function

### Requirement: Missing inputs

When an input of a computed entry isn't in the source, the computed entry SHALL be listed with no values, and its tooltip MUST name the missing input. Widgets bound to it MUST treat it as missing (see widgets).

#### Scenario: Input not logged

- **GIVEN** `/Drive/Accel` has the formula `derivative(Drive.Velocity)` and the log has no `/Drive/Velocity`
- **THEN** a graph bound to `/Drive/Accel` shows it as missing
- **AND** its tooltip in the entry browser says `/Drive/Velocity` isn't in this source

### Requirement: Computed entries from computed entries

A formula SHALL be able to use other computed entries as inputs. A computed entry that depends on itself, directly or through others, MUST be invalid, and one whose input is invalid or missing MUST be treated the same way, naming the input.

#### Scenario: Jerk from acceleration

- **GIVEN** `/Drive/Accel` has the formula `derivative(Drive.Velocity)` and `/Drive/Jerk` has `derivative(Drive.Accel)`
- **THEN** `/Drive/Jerk` is the rate of change of `/Drive/Accel`

#### Scenario: Cycle

- **GIVEN** `/A` has the formula `` `B` + 1 `` and `/B` has `` `A` + 1 ``
- **THEN** both are invalid, and their tooltips say they depend on themselves

### Requirement: Computed entries in live sessions

In a live session, computed entries SHALL update as their inputs' values arrive, without recalculating values they already have. Computed entries MUST also be calculated for each source on its own, from that source's entries.

#### Scenario: Live values

- **GIVEN** a live session with `/Drive/Accel` and its input `/Drive/Velocity`
- **WHEN** a new value of `/Drive/Velocity` arrives
- **THEN** `/Drive/Accel` gets a value at the same time

#### Scenario: Two logs

- **GIVEN** two visible logs that both have `/Drive/Accel` and `/Drive/Velocity`
- **THEN** each log's `/Drive/Accel` is calculated from its own `/Drive/Velocity`

### Requirement: Computed entries defined in dashboards

Users SHALL be able to define computed entries in a dashboard, with a name, a formula in the same language as logged formulas, and an optional output unit. Every visible source, including ones opened later, MUST calculate the shown dashboard's computed entries from its own entries, and MUST NOT calculate them while another dashboard is shown. They MUST be listed in the entry tree like other entries, with "Defined in this dashboard" in their type tooltip.

#### Scenario: Define a computed entry

- **GIVEN** a log with `/Arm/Position` in meters
- **WHEN** the user defines `/Arm/Inches` as `Arm.Position` with unit `in`
- **THEN** `/Arm/Inches` appears in the entry tree in inches, and widgets can show it

#### Scenario: Another dashboard

- **GIVEN** the "Arm" dashboard defines `/Arm/Inches`
- **WHEN** the user switches to a dashboard that doesn't
- **THEN** `/Arm/Inches` is no longer listed

### Requirement: Names of defined computed entries

A computed entry's name SHALL be refused when a source already logs an entry with it. When a source logs an entry with the name later, that source MUST show the logged entry instead.

#### Scenario: Name already logged

- **WHEN** the user names a computed entry `/Arm/Position`, which the log has
- **THEN** the name is marked as already logged, and Save is disabled

### Requirement: Defined computed entries belong to their dashboard

Computed entries a dashboard defines SHALL be saved, synced, shared, duplicated, and undone with the dashboard, each save being one undo step.

#### Scenario: Undo a change

- **GIVEN** the user changed `/Arm/Inches`'s formula
- **WHEN** they undo
- **THEN** `/Arm/Inches` has its previous formula

### Requirement: Formula editor

The entry browser's Computed section SHALL list the shown dashboard's computed entries, see the entry-browser spec, and choosing one MUST open it in an editor dialog as one text: the formula, with its last line starting with the entry's name, an optional output unit, and `=`, ex. `Drive.SpeedFt[ft/s] = abs(v)`. A "New computed entry" command MUST open a new one, and logged computed entries MUST have a "Copy as new computed entry" action that opens one with their formula.

#### Scenario: Name and unit in the text

- **WHEN** the user writes `v = Drive.Velocity` and then `Drive.SpeedFt[ft/s] = abs(v)` on the next line, and saves
- **THEN** the dashboard defines `/Drive/SpeedFt` in ft/s, calculated as `abs(Drive.Velocity)`

#### Scenario: Copy a logged formula

- **WHEN** the user chooses "Copy as new computed entry" on the logged `/Drive/Accel`
- **THEN** the editor opens with its formula, under a new name

#### Scenario: Edit on a phone

- **WHEN** the user opens a computed entry on a phone
- **THEN** the editor fills the screen

### Requirement: Entries in the editor

Next to the formula, the editor SHALL list the number, boolean, and string entries a formula can use, searchable like the entry browser. Choosing one MUST write it where the cursor is.

#### Scenario: Write an entry from the list

- **GIVEN** the cursor is inside `abs()` in the formula
- **WHEN** the user chooses `/Drive/Velocity` in the dialog's entry list
- **THEN** the formula reads `abs(Drive.Velocity)` and the formula keeps focus

### Requirement: Formula field

The formula field SHALL highlight the formula and complete entry names and functions. Hovering or selecting one MUST show a card with an entry's full name, type, unit, value at the cursor, and formula, or a function's signature with its parameter and result types, ex. `abs(x: number): number`, and description. It MUST mark problems where they are as the user types, with inputs a source doesn't have as warnings.

#### Scenario: Error while typing

- **WHEN** the user types `Arm.Position + Gyro.Yaw` and the units don't combine
- **THEN** the formula is underlined with why, and Save is disabled

### Requirement: Contextual formula suggestions

The field SHALL complete units by symbol or name inside unit brackets, ranking compatible output units first. Hovering a written or inferred unit MUST show its normalized symbol, expanded name, measure and conversion to base units when different. Earlier definitions MUST be suggested with their unit or type and show their expression and available cursor value on hover. Inside a function call the field SHALL highlight the current parameter in its signature.

#### Scenario: Choosing an output unit

- **GIVEN** `Drive.Speed = derivative(Drive.Position)` where position is in meters
- **WHEN** the user opens unit brackets after `Drive.Speed`
- **THEN** speed units come first and hovering `ft/s` shows that one foot per second is 0.3048 meters per second

#### Scenario: Nested calls

- **WHEN** the cursor is just before `1` in `clamp(max(x, y), 0, 1)`
- **THEN** the signature highlights `high` in `clamp`

### Requirement: Formula preview

The editor SHALL show hints in the formula: at the end of each definition's line and of the result's line, its value at the cursor with its unit, the result's set apart; and after each entry without a written unit, the unit it has. It SHALL also graph the result with the entries the formula uses beside the formula. The graph MUST update as the user types, and show the entries the formula uses while it has a problem.

#### Scenario: Values step by step

- **GIVEN** `/Arm/Position` is 0.0254 m at the cursor
- **WHEN** the user writes `scaled = Arm.Position * 100`, then `half = scaled / 2`
- **THEN** the lines end with `2.54 m` and `1.27 m`, and `Arm.Position` is followed by `[m]`

#### Scenario: Graph while typing

- **WHEN** the user types `Drive.SpeedFt[ft/s] = abs(Drive.Velocity)`
- **THEN** the graph shows `/Drive/SpeedFt` and `/Drive/Velocity` through the log

### Requirement: Save and discard formulas

The editor SHALL save with Save, ⌘↵ or Ctrl+Enter. Save MUST be disabled while the text has a problem, with the problem as its tooltip. Escape and Cancel MUST discard changes, and clicking outside the dialog MUST NOT close it once the user has typed.

#### Scenario: Save with the keyboard

- **WHEN** the user presses ⌘↵ in a valid formula
- **THEN** it's saved and the editor closes

### Requirement: Delete computed entries

Users SHALL be able to delete a computed entry from its editor, where Delete is apart from Cancel and Save, or from its menu. Deleting MUST NOT ask first, and MUST show a toast with Undo that brings the entry back.

#### Scenario: Undo a delete

- **WHEN** the user deletes `/Drive/Speed`, then edits a pane, then presses Undo in the toast
- **THEN** `/Drive/Speed` is back with its formula, and the pane keeps the edit

### Requirement: Dashboard variables as formula inputs

Dashboard formulas on web and desktop SHALL accept a finite number, boolean or string from the current dashboard at `/Variables/<name>`. The formula editor, previews and agent checks MUST resolve these inputs consistently. The current value SHALL apply to the entire source. Variables MUST NOT add recorded entries or change formulas logged by robot code. Native phone apps and public embeds do not run the extensions that supply these inputs.

#### Scenario: Adjust a target

- **GIVEN** a dashboard formula subtracts measured speed from `Variables.targetRPM`
- **WHEN** a widget changes the target
- **THEN** the graph recalculates the error for the whole history of each visible source
- **AND** formulas that do not depend on the target keep their cached samples

#### Scenario: Compare a mode

- **GIVEN** a dashboard uses `Variables.enabled && Variables.mode == "auto"`
- **WHEN** the mode changes from "auto" to "teleop" while enabled
- **THEN** the result changes from true to false

#### Scenario: A variable shares a name with a log entry

- **GIVEN** a variable named `target` and a logged entry at `/Variables/target`
- **THEN** the logged entry takes precedence
- **AND** in another source without that entry, a missing or unsupported variable behaves as a missing input
