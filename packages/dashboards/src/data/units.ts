import { parseUnit as parseFormulaUnit, sameDimension, type Unit } from '@team581/log-formula';
import type { EntryInfo } from './entry-kind.ts';

export { convert as convertUnit, sameDimension, type Unit } from '@team581/log-formula';

function field(object: unknown, name: string): unknown {
	return typeof object === 'object' && object !== null ? Reflect.get(object, name) : undefined;
}

export type AngleUnit = 'radians' | 'degrees' | 'rotations';

/** Unit strings in metadata and words in entry names, lowercase and without a plural `s` */
const angleUnits = new Map<string, AngleUnit>([
	['rad', 'radians'],
	['radian', 'radians'],
	['°', 'degrees'],
	['deg', 'degrees'],
	['degree', 'degrees'],
	['r', 'rotations'],
	['rot', 'rotations'],
	['rotation', 'rotations'],
	['rev', 'rotations'],
	['revolution', 'rotations'],
]);

function parseAngleUnit(text: string): AngleUnit | undefined {
	const word = text.trim().toLowerCase();
	return (
		angleUnits.get(word) ?? (word.length > 1 && word.endsWith('s') ? angleUnits.get(word.slice(0, -1)) : undefined)
	);
}

/** Words of an entry name's last part, split on punctuation and camelCase, ex. `AngleRotations` is `Angle` and `Rotations` */
function nameWords(name: string): string[] {
	const last = name.slice(name.lastIndexOf('/') + 1);
	return last.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/gu) ?? [];
}

/** An array index can hide a unit suffix or look like the exponent in Sec2. */
function unindexedName(path: string): string {
	return path.replace(/\[\d+\]$/u, '');
}

/** Read the suffix before splitting the path since the unit itself can contain a slash. */
function unitSuffix(name: string): string | undefined {
	const match = /(?:\(([^()]+)\)|\[([^[\]]+)\])\s*$/u.exec(name);
	return match?.[1] ?? match?.[2];
}

/** The unit an entry's values are in when read as an angle, from its type, then its metadata, then its name, defaulting to radians */
export function inferAngleUnit(entry: Pick<EntryInfo, 'name' | 'kind' | 'metadata'>): AngleUnit {
	// Rotation2d, and the rotations of poses
	if (entry.kind === 'struct') {
		return 'radians';
	}

	// WPILib's DataLogManager keeps NT topic properties under `properties` when it records NT
	const { unit = field(entry.metadata['properties'], 'unit') } = entry.metadata;
	const metadataUnit = typeof unit === 'string' ? parseAngleUnit(unit) : undefined;
	if (metadataUnit) {
		return metadataUnit;
	}

	const name = unindexedName(entry.name);
	const angle = parseAngleUnit(unitSuffix(name) ?? '');
	if (angle) {
		return angle;
	}

	for (const word of nameWords(name)) {
		// `R` is too short to mean rotations in a name, ex. `/Drive/FR/Speed`
		const nameUnit = word.length > 1 ? parseAngleUnit(word) : undefined;
		if (nameUnit) {
			return nameUnit;
		}
	}

	return 'radians';
}

const radiansPer: Record<AngleUnit, number> = { radians: 1, degrees: Math.PI / 180, rotations: 2 * Math.PI };

export function toRadians(value: number, unit: AngleUnit): number {
	return value * radiansPer[unit];
}

/** Short unit label, ex. `deg` */
export const angleUnitLabels: Record<AngleUnit, string> = { radians: 'rad', degrees: 'deg', rotations: 'rot' };

const meters = parseFormulaUnit('m')!;

/** Whether a unit is a length, ex. inches */
export function isLength(unit: Unit): boolean {
	return sameDimension(unit, meters);
}

/** The unit with its label as Studio shows it, ex. `m/s²` and `µs` */
function displayed(unit: Unit): Unit {
	const label = unit.label
		.replaceAll('^2', '²')
		.replaceAll('^3', '³')
		.replaceAll(/\bus\b/gu, 'µs');
	return label === unit.label ? unit : { ...unit, label };
}

/** Parses a unit like `m/s`, `meters per second`, `m/s^2`, or `RPM`, see `@team581/log-formula` */
export function parseUnit(text: string): Unit | undefined {
	const unit = parseFormulaUnit(text);
	return unit && displayed(unit);
}

/** Words too common to be units in a name, ex. the `In` of `/Intake/In` */
const ambiguousNameWords = new Set(['in', 'min']);

/** Spellings found in logs that aren't part of the formula language. */
const logAliases = new Map([
	['mps', 'm/s'],
	['mps2', 'm/s²'],
	['mps²', 'm/s²'],
	['celcius', '°C'],
	['micros', 'us'],
]);

function loggedUnit(text: string): Unit | undefined {
	return parseUnit(logAliases.get(text.trim().toLowerCase()) ?? text);
}

/** The unit a word of a name is, one letter is too short to be one, ex. `/Drive/FR/Speed` */
function wordUnit(word: string): Unit | undefined {
	if (word.length < 2 || ambiguousNameWords.has(word)) {
		return undefined;
	}
	const unit = loggedUnit(word);
	// Plurals of one letter units are too, ex. `Ns` isn't newtons. Numbers parse as a unit without factors.
	return unit?.factors.length && (word.length > 2 || unit.label.toLowerCase() === word) ? unit : undefined;
}

/** A unit from the words of a name's last part, ex. `VelocityMetersPerSec` is `m/s` */
function unitInName(path: string): Unit | undefined {
	const name = unindexedName(path);
	const suffix = unitSuffix(name);
	if (suffix) {
		const unit = loggedUnit(suffix);
		if (unit?.factors.length) {
			return unit;
		}
	}
	const words = nameWords(name.replaceAll('²', '2')).map((word) => word.toLowerCase());
	for (const [index, word] of words.entries()) {
		if (word === 'mps' && words[index + 1] === '2') {
			return loggedUnit('mps2');
		}
		const unit = wordUnit(word);
		if (!unit) {
			continue;
		}
		if (words[index + 1] === 'per') {
			const denominator = words[index + 2];
			const squared = ['squared', 'sq', '2'].includes(words[index + 3] ?? '');
			return denominator === undefined ? undefined : parseUnit(`${word}/${denominator}${squared ? '^2' : ''}`);
		}
		return unit;
	}
	const last = words.at(-1);
	const previous = words.at(-2);
	if (last === 'voltage') {
		return parseUnit('V');
	}
	// "Current" alone can mean the present value of any quantity.
	const current = last === 'limit' ? words.slice(0, -1) : words;
	if (
		current.at(-1) === 'current' &&
		['battery', 'channel', 'total', 'supply', 'torque', 'max'].includes(current.at(-2) ?? '')
	) {
		return parseUnit('A');
	}
	if ((previous === 'temp' || previous === 'temperature') && (last === 'c' || last === 'f')) {
		return parseUnit(last);
	}
	return undefined;
}

/**
 * The unit of a numeric entry, from its metadata's `unit` (or NT `properties.unit`), then a unit word in its name.
 * `undefined` when neither says, so values are shown as logged.
 */
export function inferUnit(entry: Pick<EntryInfo, 'name' | 'metadata'>): Unit | undefined {
	const { unit = field(entry.metadata['properties'], 'unit') } = entry.metadata;
	return (typeof unit === 'string' ? loggedUnit(unit) : undefined) ?? unitInName(entry.name);
}
