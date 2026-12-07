# Fixtures

Test cases shared by this library and DogLog's Java builders. Each JSON file is an array of cases:

```jsonc
{
	// Unique, Java tests find their builder by it
	"name": "tracking-error-in-inches",
	// In canonical text
	"formula": "abs(`/Arm/Position` - `/Arm/Target`) - 2[in]",
	// Optional: each input's unit and type, the result's unit, and `maxGap`, `gaps`, and `ranges`
	"units": { "/Arm/Position": "m", "/Arm/Target": "m" },
	"types": {},
	"unit": "in",
	"options": {},
	// Each input's samples as [time in µs, value], booleans are 1 or 0, strings are strings, and `null` is missing
	"inputs": {
		"/Arm/Position": [[0, 1]],
		"/Arm/Target": [
			[0, 0.9],
			[20000, 1],
		],
	},
	// The output, with `null` for undefined values, within 1e-9 relative error
	"output": [
		[0, 1.937007874015748],
		[20000, -2],
	],
	"outputUnit": "in",
	// Optional: `boolean` when the result is true or false, `struct` when it's a struct, `number` by default. A struct's
	// output has an array of its fields' values at each time, ex. `[0, [1, 2, 0.5]]`.
	"outputType": "number",
}
```

A case that should fail has `errors` instead of `output` and `outputUnit`, each with its `code` and its `from` and `to`
positions in `formula`.

- TS tests check that `format()` returns `formula` unchanged, then compare the output or errors.
- Java tests check that each case without errors has a builder that serializes to `formula`.
