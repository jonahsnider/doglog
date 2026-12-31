---
title: Computed entries
description: Log formulas that DogLog Studio calculates from other entries, like acceleration from velocity.
---

A computed entry is a number, true or false, or a WPILib struct that DogLog Studio calculates from other entries with a formula. Your robot logs only the formula, once, and Studio calculates the values when you open the log or watch a live session.

To try a formula on an existing log, [define a computed entry in Studio](/studio/computed-entries#in-studio).

## Dashboard variables

In a Studio dashboard formula, use `Variables.name` to read a number, boolean or string that an extension sets. For example, a widget can set `targetRPM` and a graph can show the resulting speed error.

```text
Shooter.ErrorRPM = Variables.targetRPM - Robot.Shooter.MeasuredRPM
```

The current value applies to the whole source. Changing it recalculates the error across the graph. An entry at the same path, such as `/Variables/targetRPM`, takes precedence. Studio treats missing variables, arrays, objects and `null` as missing inputs.

## Logging a computed entry

Build a formula with the static methods on `Formula`, then log it with `DogLog.computed()`:

```java
import static dev.doglog.Formula.*;

DogLog.log("Drive/Velocity", velocity);
DogLog.computed("Drive/Acceleration", derivative(entry("Drive/Velocity")));
```

`DogLog.computed()` only logs when the formula changes, so you can call it every loop or once at startup.

Combine values with `plus()`, `minus()`, `times()`, `div()`, `pow()`, and `negate()`:

```java
DogLog.computed(
    "Shooter/Error",
    entry("Shooter/TargetRPM").minus(entry("Shooter/MeasuredRPM")));
```

## Units

Studio converts between units, so you can combine values logged in different units of the same measure. Pass a unit to `DogLog.computed()` to choose the computed entry's unit:

```java
// Positions are logged in meters, the tolerance and the result are in inches
DogLog.computed(
    "Arm/ErrorPastTolerance",
    abs(entry("Arm/Position").minus(entry("Arm/Target"))).minus(Inches.of(2)),
    Inches);
```

Without a unit, the computed entry uses the unit of the formula's result, ex. `m/s^2` for the derivative of an entry in `m/s`.

Studio reads each input's unit from its unit metadata, or from its name, ex. `VelocityMetersPerSec`. When an entry has neither, give its unit in the formula:

```java
DogLog.computed("Drive/HeadingContinuous", unwrap(entry("Gyro/Yaw", Degrees)));
```

## Conditions

Compare formulas to make a `Condition`, a computed entry that's true or false:

```java
DogLog.computed(
    "Arm/AtTarget",
    entry("Arm/Position").isNear(entry("Arm/Target"), Inches.of(1))
        .and(Condition.entry("Intake/HasPiece")));
```

- Compare with `lessThan()`, `lessThanOrEqualTo()`, `greaterThan()`, `greaterThanOrEqualTo()`, `isEqualTo()`, and `isNotEqualTo()`. Values are converted to the same unit first, like with `plus()`.
- `isNear(other, tolerance)` is true when the values are less than `tolerance` apart. Use it instead of `isEqualTo()` for measured values. Angles aren't wrapped, so compare `wrap(a.minus(b))` with 0 to handle ±180°.
- `Condition.entry()` reads a logged boolean, and `and()`, `or()`, and `not()` combine conditions.
- `Condition.entryEquals(key, value)` is true when a logged string or enum is `value`, ex. `Condition.entryEquals("Shooter/State", ShooterState.SCORE)`.

## Structs

Make a WPILib struct from numbers with `StructFormula`, ex. a pose from a position and heading logged as separate numbers. Widgets show it like a logged struct, so you can drag it onto a field:

```java
DogLog.computed(
    "Drive/Pose",
    StructFormula.pose2d(entry("Drive/X"), entry("Drive/Y"), entry("Gyro/Yaw", Degrees)));
```

| Method                                          | Struct                                                        |
| ----------------------------------------------- | ------------------------------------------------------------- |
| `translation2d(x, y)`, `translation3d(x, y, z)` | `Translation2d`, `Translation3d`                              |
| `rotation2d(angle)`                             | `Rotation2d`                                                  |
| `rotation3d(roll, pitch, yaw)`                  | `Rotation3d`, rotated like `new Rotation3d(roll, pitch, yaw)` |
| `pose2d(x, y, angle)`                           | `Pose2d`                                                      |
| `pose3d(x, y, z, roll, pitch, yaw)`             | `Pose3d`, with the rotation from `rotation3d()`               |

Studio converts each argument to meters or radians. Angles need a known unit, ex. `entry("Gyro/Yaw", Degrees)`. A struct has no value while one of its arguments is missing.

## Struct fields

Each field of a logged struct is an entry, ex. `Drive/Pose/translation/x` for the X position of a `Pose2d` logged to `Drive/Pose`. Studio knows the units of WPILib's structs, so poses are in meters and rotations in radians:

```java
// Within 2 inches of the target X position, logged in meters
DogLog.computed(
    "Drive/AtTargetX",
    entry("Drive/Pose/translation/x").isNear(entry("Auto/Target/translation/x"), Inches.of(2)));
```

## Functions

| Function                                                            | Result                                                                                                |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `abs`, `sign`, `sqrt`                                               | Absolute value, sign (-1, 0, or 1), square root                                                       |
| `floor`, `ceil`, `round`                                            | Round down, up, or to the nearest integer in the input unit. Halves round away from zero.             |
| `round(value, decimals)`                                            | Round in the input unit to `decimals` places. Use a nonnegative integer constant.                     |
| `min`, `max`, `hypot`                                               | Smallest, largest, or vector length of two or more values                                             |
| `clamp(value, low, high)`                                           | The value limited to `low` through `high`                                                             |
| `deadband(value, width)`                                            | 0 when the value is within `width` of 0                                                               |
| `sin`, `cos`, `atan2(y, x)`                                         | Trigonometry, angles need a known unit                                                                |
| `wrap`, `unwrap`                                                    | An angle wrapped to a half turn either way, or counting past it                                       |
| `derivative`, `integral`                                            | Rate of change per second, or sum over time in seconds                                                |
| `avgOverTime(value)`                                                | Average since the start, weighted by time. A `Condition` averages to the fraction of time it was true |
| `minOverTime`, `maxOverTime`                                        | Smallest or largest value since the start                                                             |
| Any of these with a window, ex. `avgOverTime(value, Seconds.of(2))` | The same over the last window                                                                         |
| `isNear(other, tolerance)`                                          | Whether two values are less than `tolerance` apart                                                    |
| `count(condition)`                                                  | How many times a `Condition` became true, ex. game pieces collected                                   |
| `time(condition)`                                                   | Seconds a `Condition` was true the latest time, counting up while it's true                           |
| `totalTime(condition)`                                              | Seconds a `Condition` was true since the start                                                        |

## How values are calculated

- A computed entry has a value each time one of its inputs is logged, once every input has been logged. Inputs hold their latest value between samples.
- `derivative` and `integral` start over after a gap longer than 0.5 s, or a disconnect in a live session.
- `count`, `time`, `totalTime`, `avgOverTime`, `minOverTime`, and `maxOverTime` skip disconnects instead of starting over, and count a value until the next sample however long that is, so entries logged only when they change work. With a window, they have no value until a full window of samples was logged.
- Undefined results, like dividing by zero, have no value, and graphs break the line there. A condition keeps its previous value until it's defined again.
- Computed entries can use other computed entries.

When a formula can't be calculated, ex. its input wasn't logged, Studio marks the entry with a warning icon. Hover the icon to see the formula and the problem.
