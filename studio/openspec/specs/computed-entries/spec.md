# computed-entries Specification

## Purpose

Define computed entries: numeric or boolean entries whose values Studio calculates from other entries with a formula that robot code logs, ex. acceleration from velocity, a tracking error from a setpoint and a measurement, or whether a mechanism is at its target. Computed entries are shown, bound, and converted like logged entries, so every widget works with them. Formulas use the `@team581/log-formula` language, which defines their syntax, functions, and units.

## Requirements

### Requirement: Computed entries from logged formulas

A string entry with `doglog.formula` metadata of `1` SHALL be shown as a computed entry with the same name, whose values are calculated from its formula. A computed entry MUST be listed in the entry browser, searched, dragged, and bound like a logged entry of its kind, and its type icon MUST mark it as computed. Hovering the icon MUST show the formula. When the formula entry was logged more than once, its latest formula MUST be used for the whole source.

#### Scenario: Acceleration from velocity

- **GIVEN** a log has `/Drive/Velocity` and a string entry `/Drive/Accel` with `doglog.formula` metadata and the formula ``derivative(`Drive/Velocity`)``
- **THEN** the entry browser lists `/Drive/Accel` as a computed numeric entry
- **WHEN** the user drags `/Drive/Accel` onto a graph
- **THEN** the graph plots the velocity's rate of change

#### Scenario: The formula changes

- **GIVEN** `/Drive/Accel` was logged with one formula at 2 s and a different one at 60 s
- **THEN** every value of `/Drive/Accel` is calculated with the formula logged at 60 s

### Requirement: Paths relative to where robot code publishes

A path in a formula SHALL name the entry with that name. When there isn't one, Studio MUST look for the path under each folder the formula entry is in, outermost first, since robot code logs keys relative to where its telemetry is published.

#### Scenario: Telemetry published under a folder

- **GIVEN** a live session has `/Telemetry/Formulas/One`, `/Telemetry/Formulas/Two`, and `/Telemetry/Formulas/Three` with the formula `` `Formulas/One` + `Formulas/Two` ``
- **THEN** `/Telemetry/Formulas/Three` is calculated from `/Telemetry/Formulas/One` and `/Telemetry/Formulas/Two`

### Requirement: Boolean computed entries

A computed entry whose formula's result is true or false, ex. a comparison, SHALL be a boolean entry, and logged boolean entries MAY be its inputs. When its result is missing, ex. while an input is `NaN`, it MUST have no sample then, so its previous value is shown until the next one.

#### Scenario: At target

- **GIVEN** `/Arm/AtTarget` has the formula ``near(`Arm/Position`, `Arm/Target`, 1[in]) && `Intake/HasPiece` `` where `/Intake/HasPiece` is a logged boolean
- **THEN** the entry browser lists `/Arm/AtTarget` as a computed boolean entry
- **AND** it's true only while the arm is within 1 in of its target and the intake has a piece

### Requirement: Values follow their inputs

A computed entry SHALL have a value at each time any of its inputs was logged, starting once every input has been logged. Between their own samples, inputs MUST hold their latest value. A computed entry MUST NOT have values before all of its inputs have one.

#### Scenario: Inputs logged at different times

- **GIVEN** `/Shooter/Error` has the formula `` `Shooter/Target` - `Shooter/Measured` ``
- **AND** `/Shooter/Target` was logged as 3000 at 1 s, and `/Shooter/Measured` as 2900 at 1.5 s and 2950 at 2 s
- **THEN** `/Shooter/Error` has 100 at 1.5 s and 50 at 2 s, and no value before 1.5 s

### Requirement: Changes over time

Functions of change over time, `derivative` and `integral`, SHALL use the time between samples. `integral` MUST add each value times the time until the input's next sample, and `derivative` MUST be the change since the previous sample divided by the time between them. Both MUST start over after a gap: a disconnect in a live session or recording, or a period longer than 0.5 s with no samples of the input.

#### Scenario: Integral of a held value

- **GIVEN** `/Drive/Distance` has the formula ``integral(`Drive/Speed`)``
- **AND** `/Drive/Speed` was logged as 2 m/s at 0 s, 0.02 s, and 0.04 s
- **THEN** `/Drive/Distance` is 0 m at 0 s, 0.04 m at 0.02 s, and 0.08 m at 0.04 s

#### Scenario: Gap in a live session

- **GIVEN** `/Drive/Distance` has the formula ``integral(`Drive/Speed`)`` in a live session
- **WHEN** the connection drops for 10 s while the robot is moving and then reconnects
- **THEN** `/Drive/Distance` starts over from 0 after the gap instead of adding the 10 s

### Requirement: Undefined results

When a formula's result is undefined, ex. dividing by zero, the computed entry's value at that time SHALL be `NaN` instead of `0` or its previous value. Graphs MUST break the line at any value that isn't finite, logged or computed, until the next value.

#### Scenario: Division by zero

- **GIVEN** `/Drive/Ratio` has the formula `` `Drive/A` / `Drive/B` ``
- **WHEN** `/Drive/B` is 0 from 4 s to 5 s
- **THEN** a graph of `/Drive/Ratio` has a break from 4 s to 5 s

### Requirement: Units of computed entries

A computed entry's unit SHALL be its formula entry's `unit` metadata when it has one, and otherwise the unit of its formula's result. Inputs MUST have the unit the entry-units spec infers for them, unless the formula names one. Studio MUST convert inputs before calculating, so formulas mixing units of the same measure are correct.

#### Scenario: Meters and inches

- **GIVEN** `/Arm/Error` has the formula ``abs(`Arm/Position` - `Arm/Target`) - 2[in]`` and unit metadata `in`
- **AND** `/Arm/Position` and `/Arm/Target` have unit metadata `m`
- **WHEN** `/Arm/Position` is 1 m and `/Arm/Target` is 0.9 m
- **THEN** `/Arm/Error` is about 1.94 in

#### Scenario: Unit from the formula

- **GIVEN** `/Drive/Accel` has the formula ``derivative(`Drive/Velocity`)`` and no unit metadata
- **AND** `/Drive/Velocity` has unit metadata `m/s`
- **THEN** `/Drive/Accel` is in `m/s^2`

#### Scenario: Unit named in the formula

- **GIVEN** `/Drive/Spin` has the formula ``unwrap(`Gyro/Yaw`[deg])``
- **AND** `/Gyro/Yaw` has no unit metadata
- **THEN** `/Gyro/Yaw` is read as degrees

### Requirement: Invalid formulas

A computed entry whose formula isn't valid SHALL be listed with no values, and its type icon MUST show it has an error, with the error in its tooltip. Formulas MUST be invalid when they don't parse, call a function Studio doesn't have, combine units of different measures, or use an angle function on an input whose unit isn't known.

#### Scenario: Units that don't combine

- **GIVEN** `/Bad/Sum` has the formula `` `Drive/X` + `Drive/Time` `` where `/Drive/X` has unit metadata `m` and `/Drive/Time` has `s`
- **THEN** `/Bad/Sum` has no values
- **AND** its tooltip says length and time can't be added

#### Scenario: Unknown function

- **GIVEN** `/Drive/Smooth` has the formula ``smooth(`Drive/Velocity`)``
- **THEN** its tooltip says `smooth` isn't a function

### Requirement: Missing inputs

When an input of a computed entry isn't in the source, the computed entry SHALL be listed with no values, and its tooltip MUST name the missing input. Widgets bound to it MUST treat it as missing (see widgets).

#### Scenario: Input not logged

- **GIVEN** `/Drive/Accel` has the formula ``derivative(`Drive/Velocity`)`` and the log has no `/Drive/Velocity`
- **THEN** a graph bound to `/Drive/Accel` shows it as missing
- **AND** its tooltip in the entry browser says `/Drive/Velocity` isn't in this source

### Requirement: Computed entries from computed entries

A formula SHALL be able to use other computed entries as inputs. A computed entry that depends on itself, directly or through others, MUST be invalid, and one whose input is invalid or missing MUST be treated the same way, naming the input.

#### Scenario: Jerk from acceleration

- **GIVEN** `/Drive/Accel` has the formula ``derivative(`Drive/Velocity`)`` and `/Drive/Jerk` has ``derivative(`Drive/Accel`)``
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
