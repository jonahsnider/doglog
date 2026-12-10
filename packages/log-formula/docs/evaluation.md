# Evaluation

## When a formula has values

- An entry has a value at each of its samples, and holds it until its next sample.
- An operation or function has a value at each time any entry it uses was logged, once all of them have a value.
- Samples of different entries at the same time give one value.

`Shooter.Target - Shooter.Measured` has a value whenever either entry was logged. `derivative(Shooter.Measured)` only has values
when `Measured` was logged.

A non-finite input, or a result that isn't defined, ex. dividing by zero, makes the value undefined. The output stores
undefined values as `NaN`.

## Change over time

`integral` and `derivative` measure time in seconds between their argument's values.

| Function        | First value | Each later value                                                   |
| --------------- | ----------- | ------------------------------------------------------------------ |
| `integral(x)`   | `0`         | The previous total plus the previous value times the time since it |
| `derivative(x)` | Undefined   | The change since the previous value, divided by the time since it  |

`unwrap` also depends on the previous value.

These functions, and the others below that depend on earlier values, calculate every value of their argument even inside
a [conditional](language.md#conditionals)'s result that isn't chosen, so `Intake.HasPiece ? integral(Intake.Current) : 0`
is the total since the start while `HasPiece` is true, not only the time it was true.

### Gaps

These functions start over after a gap:

- A range the caller passes in `gaps`, ex. a live session's disconnects.
- More than `maxGap` between two values of the argument, 0.5 s by default. Time outside `ranges` doesn't count.
- An undefined value of the argument.

After a gap, `integral` restarts at `0`, `derivative` is undefined at the first value, and `unwrap` continues from the
new value.

### Time ranges

When the caller passes `ranges`, values outside them are undefined. Leaving a range pauses these functions instead of
starting them over:

- `integral` keeps its total and only adds time inside the ranges.
- `derivative` is undefined at the first value of each range.
- `unwrap` continues from the next value.

### Over time

`avg_over_time`, `min_over_time`, and `max_over_time` use the values since the first one, or over the last `window`.
Like `integral`, a value counts from its time until the argument's next value.

| Function                               | First value | Each later value                                                                        |
| -------------------------------------- | ----------- | --------------------------------------------------------------------------------------- |
| `avg_over_time(x)`                     | The value   | Each value weighted by how long it was held, so ones logged more often don't count more |
| `min_over_time(x)`, `max_over_time(x)` | The value   | The smallest or largest value, including the current one                                |
| With a `window`                        | Undefined   | The same over the last `window`, undefined until a full one passes                      |

- `window` needs a unit of time and can't use entries, ex. `500[ms]`. The result is undefined when it's `0` or less.
- `avg_over_time` of true or false values is the fraction of the time they were true.
- Gaps the caller passes in `gaps`, undefined values, and time outside `ranges` don't count, but don't start these
  functions over. A window reaches back past them to earlier values.
- `maxGap` doesn't apply, so values logged rarely or only when they change still count until the next one.

## Conditions over time

`count`, `time`, and `total_time` read the times a condition was true. Like `integral`, a value counts from its time
until the argument's next value.

| Function                | First value                  | Each later value                                                                     |
| ----------------------- | ---------------------------- | ------------------------------------------------------------------------------------ |
| `count(condition)`      | `1` when true, otherwise `0` | Adds `1` each time `condition` changes from false to true                            |
| `time(condition)`       | `0`                          | Seconds since `condition` became true, then that time's length until it's true again |
| `total_time(condition)` | `0`                          | Adds the seconds `condition` was true                                                |

- `time` keeps a time's length after it ends, so `time(Shooter.State == "SCORE")` is how long the latest score took.
  To check how long a condition has been true right now, also check the condition, ex.
  `Motor.Stalled && time(Motor.Stalled) > 0.5[s]`.
- `maxGap` doesn't apply, so values logged only when they change count until the next one.
- Gaps the caller passes in `gaps`, undefined values, and time outside `ranges` don't count, but don't start these
  functions over. A condition that's true on both sides of a gap is the same time, and isn't counted again.

## Incremental evaluation

`sync()` calculates values for new samples and keeps earlier output. Inputs must only grow.

- After an input's samples change or are removed, call `reset()`, and the next `sync()` starts over.
- When an input gets a sample before the latest output, the evaluator starts over and `sync()` returns
  `{ restarted: true }`.
