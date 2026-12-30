# Language

A formula is one or more lines. Every line but the last names a value, and the last line is the result.

```text
gyro = integral(abs(derivative(unwrap(Main.RobotHeading[deg]))))
wheels = integral(abs(Main.AngularVelocity[deg/s]))
gyro / wheels
```

## Syntax

```ebnf
formula    = { name "=" expression newline } expression ;
expression = conditional ;
conditional = or [ "?" expression ":" expression ] ;
or         = and { ("||" | "or") and } ;
and        = not { ("&&" | "and") not } ;
not        = ("!" | "not") not | comparison ;
comparison = sum [ ("<" | "<=" | ">" | ">=" | "==" | "!=") sum | "in" list ] ;
sum        = product { ("+" | "-") product } ;
product    = unary { ("*" | "/" | "%") unary } ;
unary      = "-" unary | power ;
power      = atom [ "^" unary ] ;
atom       = number [ unit ] | string | "true" | "false" | entry [ unit ] | name | call | "(" expression ")" ;
list       = "[" expression { "," expression } "]" ;
call       = name "(" expression { "," expression } ")" ;
entry      = segment "." segment { "." segment } | "`" path "`" ;
unit       = "[" unit-text "]" ;
string     = '"' text '"' ;
```

| Element | Rules                                                                                                          |
| ------- | -------------------------------------------------------------------------------------------------------------- |
| Number  | Decimal with an optional exponent: `2`, `.5`, `9.81e0`.                                                        |
| Entry   | Segments joined by `.`: `Arm.Position` is `/Arm/Position`. Needs at least one `.` and no spaces.               |
| Segment | Letters, digits, and `_`. Only the first can't start with a digit: `Drive.Modules.0.angle`.                    |
| String  | Text in double quotes, ex. `"SCORE"`. `\` escapes a double quote or backslash.                                 |
| Path    | Any entry in backticks, ex. `` `Velocity` ``. `/` separates segments, and `\` escapes a backtick or backslash. |
| Name    | Letters, digits, and `_`, not starting with a digit. Defined once, before use. Can't be a function name.       |
| Word    | `and`, `or`, and `not` mean `&&`, `\|\|`, and `!`. They, `in`, `true`, and `false` can't be names.             |
| Unit    | In brackets, only after a number or entry: `2[in]`, `Gyro.Yaw[deg]`.                                           |
| Newline | `;` also ends a line.                                                                                          |

`^` binds tightest and is right-associative, then unary `-`, then `* / %`, then `+ -`, then comparisons and `in`, then `!`, then
`&&`, then `||`, then `? :`, which is right-associative. `-2^2` is `-4`, `!a < b` is `!(a < b)`, and `a ? b : c ? d : e`
is `a ? b : (c ? d : e)`. Comparisons don't chain: `a < b < c` and `a in [b] == c` are errors.

`%` is the remainder of dividing, with the left side's sign like Java's, so `-370[deg] % 360[deg]` is `-10[deg]`. Use
`wrap()` for angles.

A formula must use at least one entry. It has no comments.

### Canonical text

Logs store formulas in canonical text, which `format()` returns:

- One line, with no names.
- Entries with dots when every segment fits, otherwise in backticks starting with `/`.
- One space around binary operators and after commas.
- `&&`, `||`, and `!`, not the words.
- Parentheses only where precedence needs them, and around comparisons, `&&`, and `||` after `!`.
- Numbers in the shortest form that reads back as the same double.
- Units in canonical form, ex. `m/s^2`.
- Strings in double quotes, with only `"` and `\` escaped.

```text
abs(Arm.Position - Arm.Target) - 2[in]
```

## Units

A unit is a scale and a power of each dimension: length, mass, time, current, temperature, and angle. Angle is a
dimension, so degrees, radians, and rotations convert to each other.

Unit text joins unit names with `*` and `/`, each with an optional integer power: `m/s^2`, `N*m`, `rot/min`. Names
ignore case and plurals, and `per` means `/`.

| Dimension   | Units                                                                               |
| ----------- | ----------------------------------------------------------------------------------- |
| Length      | `m` (meter, metre), `cm`, `mm`, `in` (inch), `ft` (foot, feet)                      |
| Mass        | `kg`, `g`, `lb` (pound)                                                             |
| Time        | `s` (sec, second), `ms`, `us` (`µs`), `min` (minute)                                |
| Angle       | `rad` (radian), `deg` (`°`, degree), `rot` (`r`, rotation, `rev`, revolution)       |
| Current     | `A` (amp, ampere), `mA`                                                             |
| Temperature | `K` (kelvin), `°C` (`C`, celsius), `°F` (`F`, fahrenheit)                           |
| Derived     | `V` (volt), `mV`, `N` (newton), `J` (joule), `W` (watt), `Hz` (hertz), `rpm`, `rps` |

`°C` and `°F` can only be added, subtracted, compared, chosen with `? :`, or passed to `min`, `max`, `clamp`,
rounding functions, and the `_over_time` functions. Adding or subtracting them gives a difference in `K`.

### Operations

| Operation                                           | Arguments                                                          | Result's unit                    |
| --------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------- |
| `+ - %`, `min`, `max`, `clamp`, `hypot`, `deadband` | Same dimension, converted to the first's unit                      | The first argument's             |
| `? :`                                               | Both results the same dimension, converted to the first's unit     | The first result's               |
| `*`, `/`                                            | Any                                                                | Combined, ex. `m` / `s` is `m/s` |
| `^`                                                 | A power without a unit, an integer number when the base has a unit | Each power multiplied            |
| `sqrt`                                              | Even powers                                                        | Each power halved                |
| `integral`, `derivative`                            | Any                                                                | Multiplied or divided by `s`     |
| `time`, `total_time`                                | True or false                                                      | `s`                              |
| `count`                                             | True or false                                                      | None                             |
| `avg_over_time`, `min_over_time`, `max_over_time`   | Any, and a window of time                                          | The first argument's             |
| `sin`, `cos`                                        | An angle                                                           | None                             |
| `atan2`                                             | Same dimension                                                     | `rad`                            |
| `wrap`, `unwrap`                                    | An angle                                                           | The argument's                   |
| `abs`                                               | Any                                                                | The argument's                   |
| `sign`                                              | Any                                                                | None                             |
| `floor`, `ceil`                                     | Any                                                                | The argument's                   |
| `round`                                             | Any, plus an optional unitless nonnegative integer constant        | The first argument's             |
| `< <= > >= == !=`, `in`, `near`                     | Same dimension                                                     | True or false                    |

Rounding uses the input unit before any output conversion. Ratios of like dimensions are unitless, so
`round(150[cm] / 1[m])` rounds `1.5` to `2`.

Combining known units of different dimensions is an error.

### Unknown units

An entry's unit comes from the formula, ex. `Gyro.Yaw[deg]`, then from the caller. When neither gives one, its
unit is unknown. Callers can read the units of WPILib struct fields, ex. a pose's `Drive.Pose.translation.x` in
`m`, with `structFieldUnit()`.

- An unknown unit isn't converted and combines with any unit.
- `+`, `-`, and functions whose arguments need the same dimension give the first known unit.
- Other operations on an unknown unit give an unknown unit.
- Angle functions on an unknown unit are an error.

Numbers without a unit take the unit of what they're added to or compared with, so `Arm.Position[m] + 0.1` adds
0.1 m. Multiplying or dividing by them only scales, so `Arm.Position[ft] * 2` is in `ft`.

### The result's unit

When the caller gives a unit for the result, the result is converted to it. Otherwise it's in the unit the rules above
give, which may be unknown.

## Booleans and strings

Comparisons, `in`, `&&`, `||`, `!`, `near`, `true`, and `false` give true or false, as do entries the caller says are
booleans. A formula whose result is true or false has no unit.

- `&&`, `||`, and `!` only take true or false values, and arithmetic, comparisons other than `==` and `!=`, and
  functions other than these only take numbers. `avg_over_time` also takes true or false, as `1` or `0`, and `count`,
  `time`, and `total_time` only take true or false.
- `==` and `!=` compare two numbers, two booleans, or two strings, so `!=` on booleans is exclusive or.
- `x in [a, b, …]` is whether `x == a`, `x == b`, or any other value in the list is true, with the same rules.
- `==` and `in` are exact, after converting units. Use `near(a, b, tolerance)` to compare measured values.
- A missing value makes the result missing, even when the other side of `&&` or `||` decides it. Only
  [conditionals](#conditionals) skip a missing value, from the result they don't choose.

```text
Intake.HasPiece && near(Arm.Position, Arm.Target, 1[in])
```

Strings are entries the caller says are strings, ex. a state machine's state, and text in double quotes. They can be
compared with `==`, `!=`, and `in`, chosen with `? :`, and passed to `contains`, `starts_with`, and `ends_with`, which all match
exactly, including case. A formula's result can't be a string.

```text
time(Shooter.State == "SCORE")
Shooter.State in ["SCORE_HIGH", "SCORE_LOW"]
total_time(starts_with(Shooter.State, "SCORE_"))
```

## Conditionals

`condition ? a : b` is `a` while `condition` is true, otherwise `b`. The condition must be true or false, and `a` and
`b` must both be numbers, both true or false, or both text. Numbers must measure the same thing, and are converted to
the first one's unit like `min()`, so a number without a unit takes the other one's.

```text
Drive.Speed > 0.1 ? Drive.Current / Drive.Speed : 0
```

Only the chosen result's value counts, so the other one being missing or undefined, ex. dividing by zero above, doesn't
make the result missing. A missing condition does. Functions of change over time in either result still calculate every
value, see [Evaluation](evaluation.md#change-over-time).

## Structs

A formula's result can be a WPILib struct, made by calling its type. Struct functions can only be the whole last line,
not part of an expression or a named value, and their arguments are numbers.

```text
Pose2d(Drive.X, Drive.Y, Gyro.Yaw[deg])
```

| Function                            | Fields                                                                       |
| ----------------------------------- | ---------------------------------------------------------------------------- |
| `Translation2d(x, y)`               | `x` and `y`, lengths                                                         |
| `Translation3d(x, y, z)`            | `x`, `y`, and `z`, lengths                                                   |
| `Rotation2d(angle)`                 | `value`, an angle                                                            |
| `Rotation3d(roll, pitch, yaw)`      | `q.w`, `q.x`, `q.y`, and `q.z`, a quaternion from three angles               |
| `Pose2d(x, y, angle)`               | `translation.x` and `translation.y`, lengths, and `rotation.value`, an angle |
| `Pose3d(x, y, z, roll, pitch, yaw)` | `translation.x`, `y`, and `z`, lengths, and `rotation` as in `Rotation3d()`  |

`Rotation3d()` and `Pose3d()` rotate by `roll` around X, then `pitch` around Y, then `yaw` around Z, each around the
fixed axes, like WPILib's `Rotation3d(roll, pitch, yaw)`.

Each argument is converted to `m` or `rad`. Numbers without a unit, and lengths whose unit isn't known, are read in
it, but an angle's unit must be known. A struct has no unit, and has no value while any of its fields is missing.

The plan's `type` is `struct`, and `struct` names its fields. The evaluator's output has a row of field values for each
timestamp, in that order.

## Functions

| Function                                               | Result                                                                                       |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `abs(x)`                                               | Absolute value                                                                               |
| `sign(x)`                                              | `-1`, `0`, or `1`                                                                            |
| `sqrt(x)`                                              | Square root, undefined below `0`                                                             |
| `floor(x)`, `ceil(x)`                                  | Rounded down or up                                                                           |
| `round(x)`                                             | Rounded to the nearest integer, halves away from `0`                                         |
| `round(x, decimals)`                                   | Rounded to `decimals` places in the unit of `x`, halves away from `0`                        |
| `min(a, b, …)`                                         | Smallest of two or more values                                                               |
| `max(a, b, …)`                                         | Largest of two or more values                                                                |
| `clamp(x, low, high)`                                  | `x` limited to `low` through `high`, undefined when `low` > `high`                           |
| `deadband(x, width)`                                   | `0` when `abs(x)` ≤ `width`, otherwise `x`                                                   |
| `near(a, b, tolerance)`                                | Whether `abs(a - b)` < `tolerance`, undefined when `tolerance` < `0`                         |
| `hypot(a, b, …)`                                       | Square root of the sum of squares                                                            |
| `contains(text, part)`                                 | Whether `text` has `part` in it                                                              |
| `starts_with(text, prefix)`, `ends_with(text, suffix)` | Whether `text` starts with `prefix` or ends with `suffix`                                    |
| `sin(angle)`, `cos(angle)`                             | Sine and cosine                                                                              |
| `atan2(y, x)`                                          | Angle of the point `(x, y)`                                                                  |
| `wrap(angle)`                                          | The same angle in [-180°, 180°)                                                              |
| `unwrap(angle)`                                        | The angle without jumps at ±180°                                                             |
| `derivative(x)`                                        | Rate of change, see [Evaluation](evaluation.md#change-over-time)                             |
| `integral(x)`                                          | Running total over time, see [Evaluation](evaluation.md#change-over-time)                    |
| `avg_over_time(x)`                                     | Average since the start, see [Evaluation](evaluation.md#over-time)                           |
| `avg_over_time(x, window)`                             | Average over the last `window`, ex. `2[s]`, see [Evaluation](evaluation.md#over-time)        |
| `min_over_time(x)`, `max_over_time(x)`                 | Smallest or largest value since the start                                                    |
| `min_over_time(x, window)`, `max_over_time(x, window)` | Smallest or largest value over the last `window`                                             |
| `count(condition)`                                     | How many times `condition` became true, see [Evaluation](evaluation.md#conditions-over-time) |
| `time(condition)`                                      | Seconds `condition` was true the latest time, counting up while it is                        |
| `total_time(condition)`                                | Seconds `condition` was true since the start                                                 |

Apps can add functions, see [Add a custom function](custom-functions.md). Logged formulas only use the functions above.

## Logs

A logged formula is a string entry whose value is canonical text, with the metadata property `doglog.formula` set to
the language version, `1`. The computed entry has the same name. Its unit is the string entry's `unit` metadata, when
there is one.

New functions and units keep the version. A change to what an existing formula means makes version `2`, and the
library keeps reading earlier versions.
