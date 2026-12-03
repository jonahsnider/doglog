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
	  }
);

/** Define a function to pass to `check()`, see `docs/custom-functions.md` */
export function defineFunction<T extends FormulaFunction>(definition: T): T {
	return definition;
}

const rad = parseUnit('rad')!;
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

const withoutUnit = (name: string) => (units: readonly (Unit | undefined)[]) =>
	units.every((unit) => unit === undefined || sameDimension(unit, noUnit))
		? noUnit
		: `${name}() needs a number without a unit, not ${describeUnit(units.find((unit) => unit !== undefined)!)}`;

const map = (
	name: string,
	apply: (args: readonly number[]) => number,
	rest: Partial<Omit<FormulaFunction, 'name' | 'apply' | 'create'>> = {},
): FormulaFunction => ({ name, arguments: 1, apply, ...rest });

const variadic = { arguments: { min: 2 }, sameDimension: true } as const;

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
	map('floor', ([x]) => Math.floor(x!), {
		unit: withoutUnit('floor'),
		signature: 'floor(x)',
		description: 'Rounded down',
	}),
	map('ceil', ([x]) => Math.ceil(x!), { unit: withoutUnit('ceil'), signature: 'ceil(x)', description: 'Rounded up' }),
	map('round', ([x]) => Math.sign(x!) * Math.round(Math.abs(x!)), {
		unit: withoutUnit('round'),
		signature: 'round(x)',
		description: 'Rounded to the nearest integer, halves away from 0',
	}),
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
];
