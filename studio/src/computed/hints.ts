import { type Expression, format, type Formula, parse } from '@team581/log-formula';
import { draftEntry, valueAt } from '@/computed/preview';
import type { ComputedEntry } from '@/data/computed-entry';
import { findInput } from '@/data/computed-entry';
import type { DataSet } from '@/data/data-set';
import { type Entry, useDataVersion } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { inferUnit } from '@doglog/dashboards/data/units';
import { useCursorTime } from '@/timeline/timeline';

/**
 * Text shown in the formula without being part of it, like a code editor's inlay hints: `unit` after an entry whose
 * unit isn't written, `step` at the end of a definition's line, and `result` at the end of the last line
 */
export type FormulaHint = { readonly at: number; readonly text: string; readonly kind: 'unit' | 'step' | 'result' };

/** Each definition in the formula, calculated on its own so its values can be shown on its line */
export type FormulaStep = { readonly at: number; readonly entry: ComputedEntry };

function* entryReferences(expression: Expression): Generator<Extract<Expression, { type: 'entry' }>> {
	switch (expression.type) {
		case 'entry':
			yield expression;
			break;
		case 'call':
			for (const argument of expression.arguments) {
				yield* entryReferences(argument);
			}
			break;
		case 'negate':
		case 'not':
			yield* entryReferences(expression.operand);
			break;
		case 'binary':
			yield* entryReferences(expression.left);
			yield* entryReferences(expression.right);
			break;
		case 'in':
			yield* entryReferences(expression.value);
			for (const value of expression.list) {
				yield* entryReferences(value);
			}
			break;
		case 'conditional':
			yield* entryReferences(expression.condition);
			yield* entryReferences(expression.ifTrue);
			yield* entryReferences(expression.ifFalse);
			break;
		default:
			break;
	}
}

function parsed(formula: string): Formula | undefined {
	return parse(formula).formula;
}

/** The units of the entries in `formula` that don't have one written, read from their metadata or names */
export function unitHints(entries: ReadonlyMap<string, Entry>, name: string, formula: string): FormulaHint[] {
	const tree = parsed(formula);
	if (!tree) {
		return [];
	}
	return [...tree.definitions.map(({ value }) => value), tree.result].flatMap((expression) =>
		[...entryReferences(expression)].flatMap((reference) => {
			const entry = reference.unit === undefined ? findInput(entries, name, reference.path) : undefined;
			const label = entry && inferUnit(entry)?.label;
			return label !== undefined && label !== ''
				? [{ at: reference.to, text: `[${label}]`, kind: 'unit' as const }]
				: [];
		}),
	);
}

/**
 * Each definition of `formula`, whose target is blanked out, as an entry of its own calculated from the definitions up
 * to it. `name` places it with the edited entry, so its paths resolve the same way.
 */
export function formulaSteps(data: DataSet, name: string, formula: string): FormulaStep[] {
	const tree = parsed(formula);
	if (!tree) {
		return [];
	}
	return tree.definitions.map((definition, index) => {
		const step: Formula = {
			definitions: tree.definitions.slice(0, index + 1),
			result: { type: 'name', name: definition.name, from: definition.from, to: definition.from },
		};
		return { at: definition.to, entry: draftEntry(data, name, format(step), undefined) };
	});
}

/** What the editor's hints are made from */
export type HintSources = {
	readonly data: DataSet | undefined;
	readonly entries: ReadonlyMap<string, Entry>;
	/** The edited entry's name, empty when the text doesn't have one yet */
	readonly name: string;
	/** The editor's text with the target blanked out */
	readonly formula: string;
	/** The result, `undefined` while the formula has a problem */
	readonly preview: ComputedEntry | undefined;
	/** The result's unit */
	readonly unit: string | undefined;
};

// Samples change in place, so React Compiler needs the data version to read them again
function valueText(entry: ComputedEntry, time: number, unit: string | undefined, _dataVersion: number): string {
	const value = valueAt(entry, time);
	if (value === undefined) {
		return '—';
	}
	return typeof value === 'number' && unit !== undefined && unit !== ''
		? `${formatValue(value)} ${unit}`
		: formatValue(value);
}

/** Units of entries, and each definition's and the result's value at the cursor */
export function useFormulaHints({ data, entries, name, formula, preview, unit }: HintSources): FormulaHint[] {
	const time = useCursorTime();
	const dataVersion = useDataVersion();
	const units = unitHints(entries, name, formula);
	const steps = data === undefined ? [] : formulaSteps(data, name, formula);
	if (time === undefined) {
		return units;
	}
	const values = steps.flatMap(({ at, entry }) =>
		entry.problem === undefined
			? [{ at, text: valueText(entry, time, inferUnit(entry)?.label, dataVersion), kind: 'step' as const }]
			: [],
	);
	const result = preview && {
		at: formula.trimEnd().length,
		text: valueText(preview, time, unit, dataVersion),
		kind: 'result' as const,
	};
	return [...units, ...values, ...(result ? [result] : [])];
}
