import { parseUnit as parseFormulaUnit, sameDimension, type Unit } from '@team581/log-formula';
import type { EntryInfo } from '@/data/entry-kind';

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

	for (const word of nameWords(entry.name)) {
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

/** The unit a word of a name is, one letter is too short to be one, ex. `/Drive/FR/Speed` */
function wordUnit(word: string): Unit | undefined {
	if (word.length < 2 || ambiguousNameWords.has(word)) {
		return undefined;
	}
	const unit = parseUnit(word);
	// Plurals of one letter units are too, ex. `Ns` isn't newtons. Numbers parse as a unit without factors.
	return unit?.factors.length === 1 && (word.length > 2 || unit.label.toLowerCase() === word) ? unit : undefined;
}

/** A unit from the words of a name's last part, ex. `VelocityMetersPerSec` is `m/s` */
function unitInName(name: string): Unit | undefined {
	const words = nameWords(name).map((word) => word.toLowerCase());
	for (const [index, word] of words.entries()) {
		const unit = wordUnit(word);
		if (!unit) {
			continue;
		}
		if (words[index + 1] === 'per') {
			const denominator = words[index + 2];
			const squared = words[index + 3] === 'squared' || words[index + 3] === 'sq';
			return denominator === undefined ? undefined : parseUnit(`${word}/${denominator}${squared ? '^2' : ''}`);
		}
		return unit;
	}
	return undefined;
}

/**
 * The unit of a numeric entry, from its metadata's `unit` (or NT `properties.unit`), then a unit word in its name.
 * `undefined` when neither says, so values are shown as logged.
 */
export function inferUnit(entry: Pick<EntryInfo, 'name' | 'metadata'>): Unit | undefined {
	const { unit = field(entry.metadata['properties'], 'unit') } = entry.metadata;
	return (typeof unit === 'string' ? parseUnit(unit) : undefined) ?? unitInName(entry.name);
}
