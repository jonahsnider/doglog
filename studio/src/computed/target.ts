import { format, normalizePath, parseUnit } from '@team581/log-formula';
import { type ComputedCheck, checkComputed, type ComputedProblem } from '@/computed/check';
import type { Entry } from '@/data/data-store';

/**
 * The editor's text for a computed entry is its formula with the entry's name, and optionally its output unit, before an
 * `=` on the last line, ex. `Drive.SpeedFt[ft/s] = abs(v)`. Only Studio's editor writes it this way, formulas are stored
 * and logged without it.
 */
export type Target = {
	/** The entry's full name, `undefined` when the last line doesn't start with one */
	readonly name: string | undefined;
	readonly unit: string | undefined;
	/** The formula, with the target replaced by spaces so problems are at the same place in the text */
	readonly formula: string;
	/** The formula without the target, as it's saved */
	readonly saved: string;
	/** Where the name and unit are in the text */
	readonly nameSpan: { readonly from: number; readonly to: number };
	readonly unitSpan: { readonly from: number; readonly to: number } | undefined;
};

// A dotted path or an entry in backticks, see the grammar's `Path` and `Entry`, then an optional unit and a lone `=`
const targetPattern = /^(?<path>[A-Za-z_]\w*(?:\.\w+)+|`(?:[^`\\\n]|\\[^\n])*`)\s*(?<unit>\[[^\]\n]*\])?\s*=(?!=)\s*/u;

/** Where the last statement starts, after the last line break or `;` outside entries and units */
function lastStatementStart(text: string): number {
	let start = 0;
	let candidate = 0;
	let quoted = false;
	let bracketed = false;
	for (let index = 0; index < text.length; index++) {
		const char = text[index]!;
		if (quoted) {
			if (char === '\\') {
				index++;
			} else if (char === '`') {
				quoted = false;
			}
		} else if (bracketed) {
			bracketed = char !== ']';
		} else if (char === '`') {
			quoted = true;
		} else if (char === '[') {
			bracketed = true;
		} else if (char === '\n' || char === ';') {
			candidate = index + 1;
		} else if (char.trim() !== '' && candidate > start) {
			start = candidate;
		}
	}
	return start + (text.slice(start).length - text.slice(start).trimStart().length);
}

/** Split the entry's name and unit from the editor's text */
export function splitTarget(text: string): Target {
	const start = lastStatementStart(text);
	const match = targetPattern.exec(text.slice(start));
	if (match?.groups?.['path'] === undefined) {
		return {
			name: undefined,
			unit: undefined,
			formula: text,
			saved: text,
			nameSpan: { from: start, to: start },
			unitSpan: undefined,
		};
	}
	const { path = '', unit } = match.groups;
	const name = normalizePath(
		path.startsWith('`') ? path.slice(1, -1).replaceAll(/\\(.)/gu, '$1') : path.replaceAll('.', '/'),
	);
	const unitText = unit?.slice(1, -1).trim();
	const unitFrom = unit === undefined ? undefined : start + match[0].indexOf(unit);
	const end = start + match[0].length;
	return {
		name,
		unit: unitText === '' ? undefined : unitText,
		formula: text.slice(0, start) + ' '.repeat(match[0].length) + text.slice(end),
		saved: text.slice(0, start) + text.slice(end),
		nameSpan: { from: start, to: start + path.length },
		unitSpan: unitFrom === undefined ? undefined : { from: unitFrom, to: unitFrom + unit!.length },
	};
}

/** How an entry is written in a formula, ex. `Drive.Speed` or `` `/Drive/Speed (m/s)` `` */
export function formulaPath(name: string): string {
	return format({ definitions: [], result: { type: 'entry', path: name, from: 0, to: 0 } });
}

/** The editor's text for a saved computed entry, see `splitTarget()` */
export function joinTarget(name: string, formula: string, unit: string | undefined): string {
	const start = lastStatementStart(formula);
	const label = unit === undefined ? '' : `[${parseUnit(unit)?.label ?? unit}]`;
	return `${formula.slice(0, start)}${formulaPath(name)}${label} = ${formula.slice(start)}`;
}

/** Problems with the name or unit, placed on them in the text */
function placeProblem(problem: ComputedProblem, target: Target, text: string): ComputedProblem {
	const span =
		problem.field === 'name'
			? target.nameSpan
			: problem.field === 'unit'
				? (target.unitSpan ?? target.nameSpan)
				: problem;
	return { ...problem, from: span.from, to: span.to, text: text.slice(span.from, span.to) };
}

/** Check the editor's text, with problems with the name or unit placed on them */
export function checkTarget(
	entries: ReadonlyMap<string, Entry>,
	text: string,
): { target: Target; result: ComputedCheck } {
	const target = splitTarget(text);
	if (target.name === undefined) {
		const message = "Start the last line with the entry's name and =, ex. Drive.Speed = abs(Drive.Velocity)";
		return {
			target,
			result: {
				errors: [
					{
						code: 'name',
						message,
						from: target.nameSpan.from,
						to: text.length,
						text: text.slice(target.nameSpan.from),
					},
				],
				warnings: [],
				inputs: [],
				type: undefined,
				unit: undefined,
			},
		};
	}
	const result = checkComputed(entries, { name: target.name, formula: target.formula, unit: target.unit });
	return { target, result: { ...result, errors: result.errors.map((problem) => placeProblem(problem, target, text)) } };
}
