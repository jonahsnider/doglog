import {
	check,
	type EntryReference,
	type Expression,
	type FormulaError,
	normalizePath,
	parse,
	parseUnit,
	type ValueType,
} from '@team581/log-formula';
import { ComputedEntry, findInput, formulaInputType } from '@/data/computed-entry';
import type { Entry } from '@/data/data-store';
import { inferUnit } from '@doglog/dashboards/data/units';

/** A problem with a computed entry, `from` and `to` are offsets in its formula */
export type ComputedProblem = {
	readonly code: FormulaError['code'] | 'name' | 'missing-entry' | 'input-type';
	readonly message: string;
	readonly from: number;
	readonly to: number;
	/** The formula text it's about */
	readonly text: string;
	/** Set for problems with the name or output unit instead of the formula */
	readonly field?: 'name' | 'unit';
};

/** A computed entry's formula checked against one source's entries */
export type ComputedCheck = {
	/** Problems that stop it from being saved */
	readonly errors: readonly ComputedProblem[];
	/** Inputs missing from this source, which only stop it from being calculated in it */
	readonly warnings: readonly ComputedProblem[];
	/** The entries each path it uses resolves to in this source, `undefined` when missing */
	readonly inputs: readonly { readonly path: string; readonly entry: string | undefined }[];
	readonly type: ValueType | 'struct' | undefined;
	/** `undefined` when it has no unit or it's unknown */
	readonly unit: string | undefined;
};

export type ComputedInput = { readonly name: string; readonly formula: string; readonly unit?: string | undefined };

function entryReferences(expression: Expression, found: EntryReference[]): void {
	switch (expression.type) {
		case 'entry':
			found.push(expression);
			break;
		case 'call':
			for (const argument of expression.arguments) {
				entryReferences(argument, found);
			}
			break;
		case 'negate':
		case 'not':
			entryReferences(expression.operand, found);
			break;
		case 'binary':
			entryReferences(expression.left, found);
			entryReferences(expression.right, found);
			break;
		case 'in':
			entryReferences(expression.value, found);
			for (const value of expression.list) {
				entryReferences(value, found);
			}
			break;
		case 'conditional':
			entryReferences(expression.condition, found);
			entryReferences(expression.ifTrue, found);
			entryReferences(expression.ifFalse, found);
			break;
		default:
			break;
	}
}

function problem(
	formula: string,
	code: ComputedProblem['code'],
	message: string,
	from = 0,
	to = formula.length,
): ComputedProblem {
	return { code, message, from, to, text: formula.slice(from, to) };
}

function fieldProblem(field: 'name' | 'unit', message: string): ComputedProblem {
	return { code: field, message, from: 0, to: 0, text: '', field };
}

/**
 * Check a computed entry the dashboard defines against a source's entries. `entries` may include the entry itself, which
 * is ignored when it's one the dashboard defines.
 */
export function checkComputed(
	entries: ReadonlyMap<string, Entry>,
	{ name, formula, unit }: ComputedInput,
): ComputedCheck {
	const errors: ComputedProblem[] = [];
	const warnings: ComputedProblem[] = [];
	const existing = entries.get(name);
	if (!name.startsWith('/') || name.endsWith('/') || name.includes('//')) {
		errors.push(fieldProblem('name', 'Names start with / and have no empty parts, ex. /Drive/Speed.'));
	} else if (existing !== undefined && !(existing instanceof ComputedEntry && existing.defined)) {
		errors.push(fieldProblem('name', `${name} is already logged.`));
	}
	if (unit !== undefined && parseUnit(unit) === undefined) {
		errors.push(fieldProblem('unit', `${unit} isn't a unit.`));
	}

	const parsed = parse(formula);
	if (parsed.formula === undefined) {
		return {
			errors: [
				...errors,
				...parsed.errors.map((error) => problem(formula, error.code, error.message, error.from, error.to)),
			],
			warnings,
			inputs: [],
			type: undefined,
			unit: undefined,
		};
	}

	const references: EntryReference[] = [];
	for (const definition of parsed.formula.definitions) {
		entryReferences(definition.value, references);
	}
	entryReferences(parsed.formula.result, references);
	const inputs = new Map<string, Entry | undefined>();
	for (const reference of references) {
		const path = normalizePath(reference.path);
		const input = findInput(entries, name, path);
		inputs.set(path, input);
		if (input === undefined) {
			warnings.push(problem(formula, 'missing-entry', `${path} isn't in this source.`, reference.from, reference.to));
		} else if (formulaInputType(input) === undefined) {
			errors.push(
				problem(
					formula,
					'input-type',
					`${input.name} isn't a number, true or false, or text.`,
					reference.from,
					reference.to,
				),
			);
		}
	}

	const plan = check(parsed.formula, {
		units: (path) => {
			const input = inputs.get(path);
			return input && inferUnit(input);
		},
		types: (path) => formulaInputType(inputs.get(path)),
		...(unit !== undefined && parseUnit(unit) !== undefined && { unit }),
	});
	errors.push(...plan.errors.map((error) => problem(formula, error.code, error.message, error.from, error.to)));
	return {
		errors,
		warnings,
		inputs: [...inputs].map(([path, input]) => ({ path, entry: input?.name })),
		type: plan.errors.length === 0 ? plan.type : undefined,
		// Numbers without a unit have an empty label
		unit: plan.unit?.label === '' ? undefined : plan.unit?.label,
	};
}
