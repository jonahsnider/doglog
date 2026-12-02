// Named apart from this module's own `convert()`
import { convert as convertQuantity } from 'convert';

/** What units measure. Angle is a dimension, so degrees, radians, and rotations convert to each other. */
export const dimensions = ['length', 'mass', 'time', 'current', 'temperature', 'angle'] as const;

/** One of `dimensions` */
export type Dimension = (typeof dimensions)[number];

/**
 * A unit, ex. `m/s^2`. Values convert to base units (meters, kilograms, seconds, amperes, kelvin, and radians) as
 * `value * scale + offset`.
 */
export type Unit = {
	/** Canonical text, ex. `m/s^2`. Empty for a number without a unit. */
	readonly label: string;
	/** The power of each dimension, ex. `{ length: 1, time: -2, … }` for `m/s^2` */
	readonly dimension: Readonly<Record<Dimension, number>>;
	readonly scale: number;
	/** Only `°C` and `°F` have one */
	readonly offset: number;
	/** The named units it's made of and their powers, ex. `[['m', 1], ['s', -2]]` */
	readonly factors: readonly (readonly [symbol: string, power: number])[];
};

type NamedUnit = { scale: number; offset: number; dimension: Partial<Record<Dimension, number>> };

const namedUnits = new Map<string, NamedUnit>();
// Lowercase names, see `parseUnit()`
const unitNames = new Map<string, string>();

function add(symbol: string, names: readonly string[], scale: number, dimension: NamedUnit['dimension'], offset = 0) {
	namedUnits.set(symbol, { scale, offset, dimension });
	for (const name of [symbol, ...names]) {
		unitNames.set(name.toLowerCase(), symbol);
	}
}

// Base units have a scale of 1. Other scales come from `convert`, so each ratio between units is defined once.
add('m', ['meter', 'metre'], 1, { length: 1 });
add('cm', ['centimeter', 'centimetre'], convertQuantity(1, 'cm').to('m'), { length: 1 });
add('mm', ['millimeter', 'millimetre'], convertQuantity(1, 'mm').to('m'), { length: 1 });
add('in', ['inch', 'inche'], convertQuantity(1, 'in').to('m'), { length: 1 });
add('ft', ['foot', 'feet'], convertQuantity(1, 'ft').to('m'), { length: 1 });
add('kg', ['kilogram'], 1, { mass: 1 });
add('g', ['gram'], convertQuantity(1, 'g').to('kg'), { mass: 1 });
add('lb', ['pound'], convertQuantity(1, 'lb').to('kg'), { mass: 1 });
add('s', ['sec', 'second'], 1, { time: 1 });
add('ms', ['millisecond'], convertQuantity(1, 'ms').to('s'), { time: 1 });
add('us', ['µs', 'microsecond'], convertQuantity(1, 'µs').to('s'), { time: 1 });
add('min', ['minute'], convertQuantity(1, 'min').to('s'), { time: 1 });
// `convert` has no current or voltage, milli is the SI prefix
add('A', ['amp', 'ampere'], 1, { current: 1 });
add('mA', ['milliamp', 'milliampere'], 0.001, { current: 1 });
add('K', ['kelvin'], 1, { temperature: 1 });
/** A temperature's scale and offset from kelvin, the scale read across a wide span so subtracting the offset keeps its precision */
function temperature(unit: '°C' | '°F'): [scale: number, offset: number] {
	const offset = convertQuantity(0, unit).to('K');
	return [(convertQuantity(1_000_000, unit).to('K') - offset) / 1_000_000, offset];
}
const [celsiusScale, celsiusOffset] = temperature('°C');
add('°C', ['c', 'celsius'], celsiusScale, { temperature: 1 }, celsiusOffset);
const [fahrenheitScale, fahrenheitOffset] = temperature('°F');
add('°F', ['f', 'fahrenheit'], fahrenheitScale, { temperature: 1 }, fahrenheitOffset);
add('rad', ['radian'], 1, { angle: 1 });
add('deg', ['°', 'degree'], convertQuantity(1, 'deg').to('rad'), { angle: 1 });
add('rot', ['r', 'rotation', 'rev', 'revolution'], convertQuantity(1, 'turn').to('rad'), { angle: 1 });
add('V', ['volt'], 1, { mass: 1, length: 2, time: -3, current: -1 });
add('mV', ['millivolt'], 0.001, { mass: 1, length: 2, time: -3, current: -1 });
add('N', ['newton'], 1, { mass: 1, length: 1, time: -2 });
add('J', ['joule'], 1, { mass: 1, length: 2, time: -2 });
add('W', ['watt'], 1, { mass: 1, length: 2, time: -3 });
add('Hz', ['hertz'], 1, { time: -1 });
add('rpm', [], namedUnits.get('rot')!.scale / namedUnits.get('min')!.scale, { angle: 1, time: -1 });
add('rps', [], namedUnits.get('rot')!.scale, { angle: 1, time: -1 });

/** Make a unit from named units and their powers, merging repeated names and dropping zero powers */
export function unitOf(factors: Iterable<readonly [symbol: string, power: number]>): Unit {
	const powers = new Map<string, number>();
	for (const [symbol, power] of factors) {
		powers.set(symbol, (powers.get(symbol) ?? 0) + power);
	}
	const kept = [...powers].filter(([, power]) => power !== 0);
	const dimension = Object.fromEntries(dimensions.map((name) => [name, 0])) as Record<Dimension, number>;
	let scale = 1;
	let offset = 0;
	for (const [symbol, power] of kept) {
		const named = namedUnits.get(symbol)!;
		scale *= named.scale ** power;
		offset = named.offset;
		for (const [name, exponent] of Object.entries(named.dimension) as [Dimension, number][]) {
			dimension[name] += exponent * power;
		}
	}
	const text = (items: [string, number][]) =>
		items.map(([symbol, power]) => (power === 1 ? symbol : `${symbol}^${power}`)).join('*');
	const numerator = kept.filter(([, power]) => power > 0);
	const denominator = kept
		.filter(([, power]) => power < 0)
		.map(([symbol, power]): [string, number] => [symbol, -power]);
	const label =
		denominator.length === 0
			? text(numerator)
			: `${numerator.length === 0 ? '1' : text(numerator)}/${text(denominator)}`;
	return { label, dimension, scale, offset, factors: kept };
}

/** A unit without dimensions, ex. a ratio of two lengths */
export const noUnit: Unit = unitOf([]);

function namedUnit(word: string): string | undefined {
	const lower = word.toLowerCase();
	return (
		unitNames.get(lower) ?? (lower.length > 1 && lower.endsWith('s') ? unitNames.get(lower.slice(0, -1)) : undefined)
	);
}

/**
 * Parse unit text, ex. `m/s^2`, `N*m`, `RPM`, or `meters per second squared`. Names ignore case and plurals. Each `/`
 * divides by the name after it. `undefined` when it isn't a unit.
 */
export function parseUnit(text: string): Unit | undefined {
	const normalized = text
		.trim()
		.replaceAll('²', '^2')
		.replaceAll('³', '^3')
		.replaceAll('·', '*')
		.replaceAll(/\s+per\s+/giu, '/')
		.replaceAll(/\s+squared\b/giu, '^2')
		.replaceAll(/\s+cubed\b/giu, '^3')
		.replaceAll(/\s*([*/^])\s*/gu, '$1');
	if (normalized === '') {
		return undefined;
	}
	const factors: [string, number][] = [];
	// Each term with the operator before it, words next to each other multiply
	for (const [, operator, word, power] of normalized.matchAll(/([*/\s]?)([^*/^\s]+)(?:\^(-?\d+))?/gu)) {
		if (word === '1' && power === undefined && factors.length === 0) {
			continue;
		}
		const symbol = namedUnit(word!);
		if (symbol === undefined) {
			return undefined;
		}
		factors.push([symbol, (operator === '/' ? -1 : 1) * Number(power ?? 1)]);
	}
	// Matches skip text they can't read, ex. `m//s`, so it must be all there
	if (normalized.replaceAll(/([*/\s]?)([^*/^\s]+)(?:\^(-?\d+))?/gu, '') !== '') {
		return undefined;
	}
	const unit = unitOf(factors);
	// Units with an offset only make sense on their own
	const offsetUnit = factors.some(([symbol]) => namedUnits.get(symbol)!.offset !== 0);
	return offsetUnit && (unit.factors.length !== 1 || unit.factors[0]![1] !== 1) ? undefined : unit;
}

/** Whether two units measure the same thing, so values convert between them */
export function sameDimension(a: Unit, b: Unit): boolean {
	return dimensions.every((name) => a.dimension[name] === b.dimension[name]);
}

/** Convert `value` between two units of the same dimension, see `sameDimension()` */
export function convert(value: number, from: Unit, to: Unit): number {
	return (value * from.scale + from.offset - to.offset) / to.scale;
}

/** What a unit measures for error messages, ex. `length`, or its label when it's not one dimension */
export function describeUnit(unit: Unit): string {
	const used = dimensions.filter((name) => unit.dimension[name] !== 0);
	if (used.length === 0) {
		return 'a number without a unit';
	}
	return used.length === 1 && unit.dimension[used[0]!] === 1 ? used[0]! : unit.label;
}
