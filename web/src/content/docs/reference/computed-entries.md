---
title: Computed entries
description: Log formulas that DogLog Studio calculates from other entries, like acceleration from velocity.
# Unlisted until Studio launches: not in the sidebar, site search, or search engines
sidebar:
  hidden: true
pagefind: false
head:
  - tag: meta
    attrs:
      name: robots
      content: noindex
---

A computed entry is a number that DogLog Studio calculates from other entries with a formula. Your robot logs only the formula, once, and Studio calculates the values when you open the log or watch a live session.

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

## Functions

| Function                    | Result                                                          |
| --------------------------- | --------------------------------------------------------------- |
| `abs`, `sign`, `sqrt`       | Absolute value, sign (-1, 0, or 1), square root                 |
| `floor`, `ceil`, `round`    | Rounded, for numbers without a unit                             |
| `min`, `max`, `hypot`       | Smallest, largest, or vector length of two or more values       |
| `clamp(value, low, high)`   | The value limited to `low` through `high`                       |
| `deadband(value, width)`    | 0 when the value is within `width` of 0                         |
| `sin`, `cos`, `atan2(y, x)` | Trigonometry, angles need a known unit                          |
| `wrap`, `unwrap`            | An angle wrapped to a half turn either way, or counting past it |
| `derivative`, `integral`    | Rate of change per second, or sum over time in seconds          |

## How values are calculated

- A computed entry has a value each time one of its inputs is logged, once every input has been logged. Inputs hold their latest value between samples.
- `derivative` and `integral` start over after a gap longer than 0.5 s, or a disconnect in a live session.
- Undefined results, like dividing by zero, have no value, and graphs break the line there.
- Computed entries can use other computed entries.

When a formula can't be calculated, ex. its input wasn't logged, Studio marks the entry with a warning icon. Hover the icon to see the formula and the problem.
