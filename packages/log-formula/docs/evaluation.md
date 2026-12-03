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

## Incremental evaluation

`sync()` calculates values for new samples and keeps earlier output. Inputs must only grow.

- After an input's samples change or are removed, call `reset()`, and the next `sync()` starts over.
- When an input gets a sample before the latest output, the evaluator starts over and `sync()` returns
  `{ restarted: true }`.
