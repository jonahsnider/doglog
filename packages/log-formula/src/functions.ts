import type { ValueType } from './check.ts';
import type { FunctionState, TimeContext } from './nodes.ts';
import { describeUnit, noUnit, parseUnit, sameDimension, type Unit, unitOf } from './units.ts';

/** A function formulas can call, see `defineFunction()` and `docs/custom-functions.md` */
export type FormulaFunction = {
	readonly name: string;
	/** How it's called, ex. `clamp(x, low, high)`, for editors */
	readonly signature?: string;
	/** What it returns, for editors */
	readonly description?: string;
	/** How many arguments it takes */
	readonly arguments: number | { readonly min: number; readonly max?: number };
	/**
	 * Whether its arguments must measure the same thing, ex. `min()`. Arguments with an unknown unit are then read in the
	 * first known unit.
	 */
	readonly sameDimension?: boolean;
	/** Indexes of arguments that can't use entries, ex. a window's length */
	readonly constants?: readonly number[];
	/** Indexes of arguments that can be true or false, passed as 1 or 0 without a unit */
	readonly booleans?: readonly number[];
	/** Indexes of arguments that must be true or false, passed as 1 or 0 without a unit */
	readonly conditions?: readonly number[];
	/**
	 * The result's unit from the arguments' units, `undefined` when unknown, or a message saying why they don't work.
	 * Defaults to the first argument's unit.
	 */
	readonly unit?: (units: readonly (Unit | undefined)[]) => Unit | undefined | string;
	/** What it returns, numbers by default. A boolean function returns 1 for true and 0 for false. */
	readonly result?: ValueType;
} & (
	| {
			/** The result from the arguments, in base units */
			readonly apply: (args: readonly number[]) => number;
	  }
	| {
			/** State for one evaluation, for a function whose result depends on earlier values */
			readonly create: () => FunctionState;
			/** Whether only the caller's gaps reset it, not `maxGap` between values, ex. for values logged when they change */
			readonly ignoresMaxGap?: boolean;
	  }
	| {
			/** The result from its arguments, which are all text, ex. `contains()` */
			readonly applyText: (args: readonly string[]) => number;
	  }
	| {
			/** The struct it makes from its arguments. Only a formula's result can be a struct. */
			readonly struct: FormulaStruct;
	  }
);

/** A struct a formula's result can be, ex. WPILib's `Pose2d` */
export type FormulaStruct = {
	/** Its type's name, ex. `Pose2d` */
	readonly name: string;
	/** What each argument measures, they're converted to base units */
	readonly arguments: readonly Unit[];
	/** Where each of its numeric fields is, ex. `['translation', 'x']` */
	readonly fields: readonly (readonly string[])[];
	/** Its fields' values from the arguments' values, in base units. Without it, each argument is a field. */
	readonly build?: (args: readonly number[]) => readonly number[];
};

/** Define a function to pass to `check()`, see `docs/custom-functions.md` */
export function defineFunction<T extends FormulaFunction>(definition: T): T {
	return definition;
}

const rad = parseUnit('rad')!;
const second = parseUnit('s')!;
const fullTurn = 2 * Math.PI;

/** `angle` (rad) from -π up to but not including π */
function wrapAngle(angle: number): number {
	return angle - fullTurn * Math.floor((angle + Math.PI) / fullTurn);
}

/** A unit rule for functions of an angle with a known unit, whose result is `result` or the angle's unit */
const angleOnly = (name: string, result?: Unit) => (units: readonly (Unit | undefined)[]) => {
	const [unit] = units;
	if (unit === undefined) {
		return `${name}() needs an angle with a known unit, ex. \`Gyro/Yaw\`[deg]`;
	}
	return sameDimension(unit, rad) ? (result ?? unit) : `${name}() needs an angle, not ${describeUnit(unit)}`;
};

const map = (
	name: string,
	apply: (args: readonly number[]) => number,
	rest: Partial<Omit<FormulaFunction, 'name' | 'apply' | 'create'>> = {},
): FormulaFunction => ({ name, arguments: 1, apply, ...rest });

const variadic = { arguments: { min: 2 }, sameDimension: true } as const;

const meter = parseUnit('m')!;

/**
 * A function making a WPILib struct, `fields` are the paths in it of its fields, ex. `translation.x`. Each argument is a
 * field with the unit in `units`, unless `build` makes the fields from the arguments.
 */
const struct = (
	name: string,
	signature: string,
	description: string,
	units: readonly Unit[],
	fields: readonly string[],
	build?: (args: readonly number[]) => readonly number[],
): FormulaFunction => ({
	name,
	signature,
	description,
	arguments: units.length,
	struct: { name, arguments: units, fields: fields.map((path) => path.split('.')), ...(build && { build }) },
});

/**
 * The quaternion `w`, `x`, `y`, and `z` of a rotation by `roll` around X, then `pitch` around Y, then `yaw` around Z,
 * each around the fixed axes, as WPILib's `Rotation3d(roll, pitch, yaw)` makes it
 */
function quaternion([roll, pitch, yaw]: readonly number[]): number[] {
	const [cr, sr] = [Math.cos(roll! / 2), Math.sin(roll! / 2)];
	const [cp, sp] = [Math.cos(pitch! / 2), Math.sin(pitch! / 2)];
	const [cy, sy] = [Math.cos(yaw! / 2), Math.sin(yaw! / 2)];
	return [
		cr * cp * cy + sr * sp * sy,
		sr * cp * cy - cr * sp * sy,
		cr * sp * cy + sr * cp * sy,
		cr * cp * sy - sr * sp * cy,
	];
}

/** A first in, first out queue that can also drop its newest items */
class Queue<T> {
	private items: T[] = [];
	private head = 0;

	get length(): number {
		return this.items.length - this.head;
	}

	get first(): T | undefined {
		return this.items[this.head];
	}

	get last(): T | undefined {
		return this.length === 0 ? undefined : this.items.at(-1);
	}

	push(item: T): void {
		this.items.push(item);
	}

	shift(): void {
		this.head++;
		if (this.head > 1024 && this.head * 2 > this.items.length) {
			this.items.splice(0, this.head);
			this.head = 0;
		}
	}

	pop(): void {
		this.items.pop();
	}
}

/** A value and the seconds it was held */
type Held = { readonly value: number; readonly seconds: number };

/** What a function of values held over time keeps track of, see `overTime()` */
type Summary = {
	/** A value was held, the newest one */
	add(held: Held): void;
	/** A value left the window, the oldest one */
	drop(held: Held): void;
	/**
	 * The result at the current value, from the values held for `seconds`. With a window, the oldest value was held for
	 * `seconds - window` before it.
	 */
	result(value: number, seconds: number, window: number | undefined, oldest: Held | undefined): number;
};

/**
 * A function of the values held over time, since the first value or over the last `window`, see
 * `docs/evaluation.md#over-time`. `summary` gets whether there's a window.
 */
function overTime(
	{ name, description, booleans }: { name: string; description: string; booleans?: readonly number[] },
	summary: (windowed: boolean) => Summary,
): FormulaFunction {
	return {
		name,
		signature: `${name}(x, window?)`,
		description: `${description} since the start, or over the last window, ex. 2[s]`,
		arguments: { min: 1, max: 2 },
		constants: [1],
		ignoresMaxGap: true,
		...(booleans !== undefined && { booleans }),
		unit: ([unit, window]) =>
			window === undefined || sameDimension(window, second)
				? unit
				: `${name}() needs a window of time, ex. 2[s], not ${describeUnit(window)}`,
		create: () => {
			let state: Summary | undefined;
			let previous: { time: number; value: number } | undefined;
			// Seconds of the values held in the window, oldest first
			let seconds = 0;
			const held = new Queue<Held>();
			return {
				step: (time, [value, window], context: TimeContext) => {
					state ??= summary(window !== undefined);
					if (previous !== undefined) {
						const entry = { value: previous.value, seconds: context.secondsInRanges(previous.time, time) };
						seconds += entry.seconds;
						state.add(entry);
						if (window !== undefined) {
							held.push(entry);
						}
					}
					previous = { time, value: value! };
					if (window === undefined) {
						return state.result(value!, seconds, undefined, undefined);
					}
					if (!(window > 0)) {
						return Number.NaN;
					}
					// Drop values held entirely before the window
					while (held.length > 0 && seconds - held.first!.seconds >= window) {
						seconds -= held.first!.seconds;
						state.drop(held.first!);
						held.shift();
					}
					return seconds < window ? Number.NaN : state.result(value!, seconds, window, held.first);
				},
				// Gaps don't count, but don't start it over
				reset: () => {
					previous = undefined;
				},
			};
		},
	};
}

/** Each value weighted by the seconds it was held */
const average = (): Summary => {
	let area = 0;
	return {
		add: ({ value, seconds }) => {
			area += value * seconds;
		},
		drop: ({ value, seconds }) => {
			area -= value * seconds;
		},
		result: (value, seconds, window, oldest) => {
			if (window === undefined) {
				return seconds === 0 ? value : area / seconds;
			}
			// The oldest value was partly held before the window
			return (area - oldest!.value * (seconds - window)) / window;
		},
	};
};

/** The largest or smallest value, including the current one */
const extreme =
	(largest: boolean) =>
	(windowed: boolean): Summary => {
		const better = (a: number, b: number) => (largest ? a > b : a < b);
		let best = Number.NaN;
		// With a window, the values that can still be the best, best first
		const candidates = new Queue<Held>();
		return {
			add: (held) => {
				if (!windowed) {
					best = Number.isNaN(best) || better(held.value, best) ? held.value : best;
					return;
				}
				while (candidates.length > 0 && !better(candidates.last!.value, held.value)) {
					candidates.pop();
				}
				candidates.push(held);
			},
			drop: (held) => {
				if (candidates.first === held) {
					candidates.shift();
				}
			},
			result: (value) => {
				const found = windowed ? (candidates.first?.value ?? Number.NaN) : best;
				return Number.isNaN(found) || better(value, found) ? value : found;
			},
		};
	};

/**
 * Seconds a condition was true, each time it became true when `eachTime` or since the start otherwise. A true value
 * counts until the next one, see `docs/evaluation.md#conditions-over-time`.
 */
function timeTrue({ name, description }: { name: string; description: string }, eachTime: boolean): FormulaFunction {
	return {
		name,
		signature: `${name}(condition)`,
		description,
		arguments: 1,
		conditions: [0],
		unit: () => second,
		ignoresMaxGap: true,
		create: () => {
			let total = 0;
			// Kept through gaps so a condition that's true on both sides is the same time, without its time
			let previous: { time: number | undefined; value: number } | undefined;
			return {
				step: (time, [value], context: TimeContext) => {
					if (previous?.value === 1 && previous.time !== undefined) {
						total += context.secondsInRanges(previous.time, time);
					} else if (eachTime && value === 1 && previous?.value !== 1) {
						total = 0;
					}
					previous = { time, value: value! };
					return total;
				},
				reset: () => {
					if (previous !== undefined) {
						previous = { time: undefined, value: previous.value };
					}
				},
			};
		},
	};
}

function rounding(name: 'floor' | 'ceil' | 'round', description: string) {
	const acceptsDecimals = name === 'round';
	const inUnit = ({ scale, offset }: Unit, decimals: number) => {
		const factor = 10 ** decimals;
		return ([value]: readonly number[]) => {
			const x = (value! - offset) / scale;
			const scaled = x * factor;
			// Once scaling loses half steps, round the original value directly where toFixed supports it.
			if (!Number.isFinite(factor) || Math.abs(scaled) >= 2 ** 52) {
				return decimals > 0 && decimals <= 100 ? Number(x.toFixed(decimals)) * scale + offset : value!;
			}
			// Compare in base units because scaling can move a value onto or across a rounding boundary.
			let rounded: number;
			if (name === 'floor' || name === 'ceil') {
				rounded = Math.round(x);
				const boundary = rounded * scale + offset;
				if (name === 'floor' && value! < boundary) rounded--;
				if (name === 'ceil' && value! > boundary) rounded++;
			} else {
				const lower = Math.floor(scaled);
				const halfway = ((lower + 0.5) / factor) * scale + offset;
				const up = value! > halfway || (value === halfway && scaled >= 0);
				rounded = (up ? lower + 1 : lower) / factor;
			}
			// atan2 distinguishes negative zero from positive zero.
			if (rounded === 0 && offset === 0) return x < 0 || Object.is(x, -0) ? -0 : 0;
			return rounded * scale + offset;
		};
	};
	return {
		...map(name, (args) => inUnit(noUnit, args[1] ?? 0)(args), {
			arguments: acceptsDecimals ? { min: 1, max: 2 } : 1,
			constants: acceptsDecimals ? [1] : [],
			signature: acceptsDecimals ? 'round(x, decimals?)' : `${name}(x)`,
			description,
		}),
		inUnit,
	};
}

export const roundingFunctions = [
	rounding('floor', 'Rounded down in the input unit'),
	rounding('ceil', 'Rounded up in the input unit'),
	rounding('round', 'Round in the input unit to the given number of decimal places (default 0), halves away from 0'),
];

/** Functions every formula can use, see `docs/language.md` */
export const builtInFunctions: readonly FormulaFunction[] = [
	map('abs', ([x]) => Math.abs(x!), { signature: 'abs(x)', description: 'Absolute value' }),
	map('sign', ([x]) => Math.sign(x!), { unit: () => noUnit, signature: 'sign(x)', description: '-1, 0, or 1' }),
	map('sqrt', ([x]) => (x! < 0 ? Number.NaN : Math.sqrt(x!)), {
		unit: ([unit]) => {
			if (unit === undefined) {
				return undefined;
			}
			return unit.factors.every(([, power]) => power % 2 === 0)
				? unitOf(unit.factors.map(([symbol, power]) => [symbol, power / 2]))
				: `sqrt() needs a unit with even powers, ex. m^2, not ${unit.label}`;
		},
		signature: 'sqrt(x)',
		description: 'Square root, undefined below 0',
	}),
	...roundingFunctions,
	map('min', (args) => Math.min(...args), {
		...variadic,
		signature: 'min(a, b, …)',
		description: 'Smallest of two or more values',
	}),
	map('max', (args) => Math.max(...args), {
		...variadic,
		signature: 'max(a, b, …)',
		description: 'Largest of two or more values',
	}),
	map('hypot', (args) => Math.hypot(...args), {
		...variadic,
		signature: 'hypot(a, b, …)',
		description: 'Square root of the sum of squares',
	}),
	map('clamp', ([x, low, high]) => (low! > high! ? Number.NaN : Math.min(Math.max(x!, low!), high!)), {
		arguments: 3,
		sameDimension: true,
		signature: 'clamp(x, low, high)',
		description: 'x limited to low through high, undefined when low > high',
	}),
	map('deadband', ([x, width]) => (Math.abs(x!) <= width! ? 0 : x!), {
		arguments: 2,
		sameDimension: true,
		signature: 'deadband(x, width)',
		description: '0 when abs(x) ≤ width, otherwise x',
	}),
	map(
		'near',
		([a, b, tolerance]) =>
			[a, b, tolerance].some((value) => Number.isNaN(value)) || tolerance! < 0
				? Number.NaN
				: Number(Math.abs(a! - b!) < tolerance!),
		{
			arguments: 3,
			sameDimension: true,
			result: 'boolean',
			signature: 'near(a, b, tolerance)',
			description: 'Whether abs(a - b) < tolerance, undefined when tolerance < 0',
		},
	),
	map('sin', ([x]) => Math.sin(x!), { unit: angleOnly('sin', noUnit), signature: 'sin(angle)', description: 'Sine' }),
	map('cos', ([x]) => Math.cos(x!), { unit: angleOnly('cos', noUnit), signature: 'cos(angle)', description: 'Cosine' }),
	map('atan2', ([y, x]) => Math.atan2(y!, x!), {
		arguments: 2,
		sameDimension: true,
		unit: () => rad,
		signature: 'atan2(y, x)',
		description: 'Angle of the point (x, y)',
	}),
	map('wrap', ([x]) => wrapAngle(x!), {
		unit: angleOnly('wrap'),
		signature: 'wrap(angle)',
		description: 'The same angle in [-180°, 180°)',
	}),
	{
		name: 'contains',
		signature: 'contains(text, part)',
		description: 'Whether text has part in it, matching case',
		arguments: 2,
		result: 'boolean',
		applyText: ([text, part]) => Number(text!.includes(part!)),
	},
	{
		name: 'starts_with',
		signature: 'starts_with(text, prefix)',
		description: 'Whether text starts with prefix, matching case',
		arguments: 2,
		result: 'boolean',
		applyText: ([text, prefix]) => Number(text!.startsWith(prefix!)),
	},
	{
		name: 'ends_with',
		signature: 'ends_with(text, suffix)',
		description: 'Whether text ends with suffix, matching case',
		arguments: 2,
		result: 'boolean',
		applyText: ([text, suffix]) => Number(text!.endsWith(suffix!)),
	},
	{
		name: 'unwrap',
		signature: 'unwrap(angle)',
		description: 'The angle without jumps at ±180°',
		arguments: 1,
		unit: angleOnly('unwrap'),
		create: () => {
			let previous: number | undefined;
			let unwrapped = 0;
			return {
				step: (_time, [angle]) => {
					unwrapped = previous === undefined ? angle! : unwrapped + wrapAngle(angle! - previous);
					previous = angle;
					return unwrapped;
				},
				reset: () => {
					previous = undefined;
				},
			};
		},
	},
	{
		name: 'integral',
		signature: 'integral(x)',
		description: 'Running total over time',
		arguments: 1,
		unit: ([unit]) => (unit === undefined ? undefined : unitOf([...unit.factors, ['s', 1]])),
		create: () => {
			let previous: { time: number; value: number } | undefined;
			let total = 0;
			return {
				step: (time, [value], context: TimeContext) => {
					total = previous === undefined ? 0 : total + previous.value * context.secondsInRanges(previous.time, time);
					previous = { time, value: value! };
					return total;
				},
				reset: () => {
					previous = undefined;
				},
			};
		},
	},
	{
		name: 'derivative',
		signature: 'derivative(x)',
		description: 'Rate of change',
		arguments: 1,
		unit: ([unit]) => (unit === undefined ? undefined : unitOf([...unit.factors, ['s', -1]])),
		create: () => {
			let previous: { time: number; value: number; range: number } | undefined;
			return {
				step: (time, [value], context: TimeContext) => {
					const range = context.rangeIndex(time);
					const result =
						previous === undefined || previous.range !== range
							? Number.NaN
							: ((value! - previous.value) * 1_000_000) / (time - previous.time);
					previous = { time, value: value!, range };
					return result;
				},
				reset: () => {
					previous = undefined;
				},
			};
		},
	},
	overTime({ name: 'avg_over_time', description: 'Average', booleans: [0] }, average),
	overTime({ name: 'min_over_time', description: 'Smallest value' }, extreme(false)),
	overTime({ name: 'max_over_time', description: 'Largest value' }, extreme(true)),
	{
		name: 'count',
		signature: 'count(condition)',
		description: 'How many times the condition became true',
		arguments: 1,
		conditions: [0],
		unit: () => noUnit,
		// Values logged only when they change still count
		ignoresMaxGap: true,
		create: () => {
			// Kept through gaps, so a condition that's true on both sides isn't counted again
			let previous = 0;
			let total = 0;
			return {
				step: (_time, [value]) => {
					if (value === 1 && previous === 0) {
						total++;
					}
					previous = value!;
					return total;
				},
			};
		},
	},
	timeTrue(
		{ name: 'time', description: 'Seconds the condition was true the latest time, counting up while it is' },
		true,
	),
	timeTrue({ name: 'total_time', description: 'Seconds the condition was true since the start' }, false),
	struct('Translation2d', 'Translation2d(x, y)', 'A position on the field', [meter, meter], ['x', 'y']),
	struct('Translation3d', 'Translation3d(x, y, z)', 'A position in 3D', [meter, meter, meter], ['x', 'y', 'z']),
	struct('Rotation2d', 'Rotation2d(angle)', 'A rotation on the field', [rad], ['value']),
	struct(
		'Rotation3d',
		'Rotation3d(roll, pitch, yaw)',
		'A rotation in 3D, by roll around X, then pitch around Y, then yaw around Z',
		[rad, rad, rad],
		['q.w', 'q.x', 'q.y', 'q.z'],
		quaternion,
	),
	struct(
		'Pose2d',
		'Pose2d(x, y, angle)',
		'A position and heading on the field',
		[meter, meter, rad],
		['translation.x', 'translation.y', 'rotation.value'],
	),
	struct(
		'Pose3d',
		'Pose3d(x, y, z, roll, pitch, yaw)',
		'A position and rotation in 3D, see Rotation3d()',
		[meter, meter, meter, rad, rad, rad],
		['translation.x', 'translation.y', 'translation.z', 'rotation.q.w', 'rotation.q.x', 'rotation.q.y', 'rotation.q.z'],
		([x, y, z, ...rotation]) => [x!, y!, z!, ...quaternion(rotation)],
	),
];
