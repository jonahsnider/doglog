# Add a custom function

Apps can add functions to the formulas they evaluate. This adds `turned`, the total angle a heading turned, where
turning left then right adds up instead of cancelling.

1. Define the function:

   ```ts
   import { defineFunction } from '@team581/log-formula';

   export const turned = defineFunction({
   	name: 'turned',
   	arguments: 1,
   	unit: ([angle]) => (angle?.dimension.angle === 1 ? angle : 'turned() needs an angle with a known unit'),
   	create: () => {
   		let previous: number | undefined;
   		let total = 0;
   		return {
   			step: (_time, [angle]) => {
   				if (previous !== undefined) {
   					const change = angle - previous;
   					total += Math.abs(change - 2 * Math.PI * Math.round(change / (2 * Math.PI)));
   				}
   				previous = angle;
   				return total;
   			},
   			reset: () => {
   				previous = undefined;
   				total = 0;
   			},
   		};
   	},
   });
   ```

   - `arguments` is a count, or `{ min, max }`.
   - `unit` gets the arguments' units, `undefined` when unknown, and returns the result's unit or an error message.
     Without it, the result has the first argument's unit.
   - `sameDimension: true` requires every argument to measure the same thing, and converts them to the first one's
     unit, like `min()`.
   - `constants` lists the indexes of arguments that can't use entries, ex. `[1]` for a window's length.
   - `booleans` lists the indexes of arguments that can be true or false, passed as `1` or `0` without a unit.
     `conditions` lists the ones that must be.
   - `step` gets each value's time (µs) and arguments, and returns the result. Values are in base units: `m`, `kg`,
     `s`, `A`, `K`, and `rad`. Values with an unknown unit are passed as they are.
   - `reset` is called at each [gap](evaluation.md#gaps). With `ignoresMaxGap: true`, only the caller's gaps and
     undefined values are gaps, not `maxGap` between values.
   - A function without state has `apply(args)` instead of `create`.
   - A function of text has `applyText(args)` instead, ex. `contains()`. Its arguments must all be text, and it gets them
     as strings.
   - `result: 'boolean'` makes it return true or false, as `1` or `0`.
   - A function that makes a struct has `struct` instead, with the struct's `name`, the unit of each of its
     `arguments`, and the `path` of each of its `fields`. Each argument is a field, unless `build` makes the fields'
     values from the arguments'. See [Structs](language.md#structs).

2. Pass it when checking formulas:

   ```ts
   const plan = check(formula, { units, functions: [turned] });
   ```

Logs from other apps can't use custom functions, since those apps don't have them.
