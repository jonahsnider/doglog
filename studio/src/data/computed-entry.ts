import {
	check,
	createEvaluator,
	type Evaluator,
	type Expression,
	type Formula,
	normalizePath,
	parse,
	type Series,
} from '@team581/log-formula';
import type { DataSet } from '@/data/data-set';
import type { Entry } from '@/data/data-store';
import { findEntry, formulaType, NumberSamples, type Samples } from '@/data/samples';
import { inferUnit } from '@/data/units';

/**
 * The entry named `name` for widgets to show, see `findEntry()`. Computed entries that can't be calculated are missing,
 * see the computed-entries spec.
 */
export function findShownEntry(entries: ReadonlyMap<string, Entry>, name: string): Entry | undefined {
	const entry = findEntry(entries, name);
	return entry instanceof ComputedEntry && entry.problem !== undefined ? undefined : entry;
}

/**
 * The entry a path in the formula of the entry named `formula` uses. Robot code logs keys relative to where its telemetry
 * is published, ex. `/Telemetry` in NetworkTables, so a path that isn't an entry is looked up under each folder the
 * formula entry is in, outermost first.
 */
function findInput<T>(entries: ReadonlyMap<string, T>, formula: string, path: string): T | undefined {
	const folders = formula.split('/');
	const roots = folders.slice(1).map((_, index) => folders.slice(0, index + 1).join('/'));
	const root = roots.find((candidate) => findEntry(entries, `${candidate}${path}`) !== undefined);
	return root === undefined ? undefined : findEntry(entries, `${root}${path}`);
}

/** Add the paths of the entries an expression uses to `paths` */
function addEntryPaths(expression: Expression, paths: Set<string>): void {
	switch (expression.type) {
		case 'entry':
			paths.add(normalizePath(expression.path));
			break;
		case 'call':
			for (const argument of expression.arguments) {
				addEntryPaths(argument, paths);
			}
			break;
		case 'negate':
			addEntryPaths(expression.operand, paths);
			break;
		case 'binary':
			addEntryPaths(expression.left, paths);
			addEntryPaths(expression.right, paths);
			break;
		default:
			break;
	}
}

/** The latest formula, parsed */
type Parsed = {
	readonly text: string | undefined;
	readonly formula: Formula | undefined;
	readonly problem: string | undefined;
	/** The entries it uses */
	readonly paths: readonly string[];
};

/** A formula checked against the entries it uses */
type Compiled = {
	readonly parsed: Parsed;
	/** The entries it uses when it was checked, and what about them changes the result, see `compile()` */
	readonly inputs: readonly (Entry | undefined)[];
	readonly key: string;
	readonly problem: string | undefined;
	readonly unit: string | undefined;
	readonly evaluator: Evaluator | undefined;
};

function unitMetadata(metadata: Readonly<Record<string, unknown>>): string | undefined {
	const { unit } = metadata;
	return typeof unit === 'string' ? unit : undefined;
}

/**
 * A numeric entry calculated from other entries with a formula that was logged as a string entry with `formulaProperty`,
 * see the computed-entries spec. Values are calculated when they're read, and kept up to date as inputs get samples.
 */
export class ComputedEntry implements Entry {
	readonly name: string;
	readonly type = formulaType;
	readonly kind = 'number';
	/** The logged formulas, the latest is used for the whole source */
	readonly formulas: Samples;
	/** The formula entry's own metadata, see `metadata` */
	logged: Readonly<Record<string, unknown>>;
	private readonly data: Pick<DataSet, 'entries' | 'gaps'>;
	private readonly output = new NumberSamples();
	private parsed: Parsed | undefined;
	private compiled: Compiled | undefined;
	// What `output` was calculated with, and the `rewrites` of each input then
	private evaluated: Compiled | undefined;
	private readonly rewrites = new Map<string, number>();
	private copied = 0;
	private derived:
		| { from: Readonly<Record<string, unknown>>; unit: string; metadata: Record<string, unknown> }
		| undefined;

	constructor(
		name: string,
		formulas: Samples,
		metadata: Readonly<Record<string, unknown>>,
		data: Pick<DataSet, 'entries' | 'gaps'>,
	) {
		this.name = name;
		this.formulas = formulas;
		this.logged = metadata;
		this.data = data;
	}

	/** The latest formula's text, `undefined` until one is logged */
	get formula(): string | undefined {
		const value = this.formulas.value(this.formulas.length - 1);
		return typeof value === 'string' ? value : undefined;
	}

	/** Why it has no values, ex. an error in its formula or a missing input */
	get problem(): string | undefined {
		return this.compile().problem;
	}

	/** The formula entry's metadata, with the unit of the formula's result when it doesn't have one */
	get metadata(): Readonly<Record<string, unknown>> {
		const { unit } = this.compile();
		if (unit === undefined || unitMetadata(this.logged) !== undefined) {
			return this.logged;
		}
		if (this.derived?.from !== this.logged || this.derived.unit !== unit) {
			this.derived = { from: this.logged, unit, metadata: { ...this.logged, unit } };
		}
		return this.derived.metadata;
	}

	set metadata(metadata: Readonly<Record<string, unknown>>) {
		this.logged = metadata;
	}

	get samples(): Samples {
		const compiled = this.compile();
		if (compiled !== this.evaluated) {
			this.evaluated = compiled;
			this.rewrites.clear();
			this.restart();
		}
		const { evaluator } = compiled;
		if (evaluator === undefined) {
			return this.output;
		}

		const inputs: Record<string, Series> = {};
		let rewritten = false;
		for (const [index, path] of compiled.parsed.paths.entries()) {
			const samples = compiled.inputs[index]!.samples;
			// Checked to be numbers by `findProblem()`
			// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Numeric entries always have `NumberSamples`
			const { numbers } = samples as NumberSamples;
			inputs[path] = { timestamps: samples.timestamps, values: numbers, length: samples.length };
			// Samples were trimmed, shifted, or inserted out of order
			if (this.rewrites.has(path) && this.rewrites.get(path) !== samples.rewrites) {
				rewritten = true;
			}
			this.rewrites.set(path, samples.rewrites);
		}
		if (rewritten) {
			evaluator.reset();
		}
		const { restarted } = evaluator.sync(inputs);
		if (rewritten || restarted) {
			this.restart();
		}
		const { output } = evaluator;
		for (let index = this.copied; index < output.length; index++) {
			this.output.push(output.timestamps[index]!, output.values[index]!);
		}
		this.copied = output.length;
		return this.output;
	}

	private restart(): void {
		if (this.output.length > 0) {
			this.output.clear();
		}
		this.copied = 0;
	}

	private parse(): Parsed {
		const text = this.formula;
		if (this.parsed !== undefined && this.parsed.text === text) {
			return this.parsed;
		}
		const { formula, errors } = text === undefined ? { formula: undefined, errors: [] } : parse(text);
		const paths = new Set<string>();
		if (formula) {
			for (const definition of formula.definitions) {
				addEntryPaths(definition.value, paths);
			}
			addEntryPaths(formula.result, paths);
		}
		const parsed = { text, formula, problem: errors[0]?.message, paths: [...paths] };
		this.parsed = parsed;
		return parsed;
	}

	/** Whether the formula uses this entry, through other computed entries */
	private dependsOnItself(): boolean {
		const seen = new Set<ComputedEntry>();
		const visit = (entry: ComputedEntry): boolean =>
			entry.parse().paths.some((path) => {
				const input = findInput(this.data.entries, entry.name, path);
				if (input === this) {
					return true;
				}
				if (!(input instanceof ComputedEntry) || seen.has(input)) {
					return false;
				}
				seen.add(input);
				return visit(input);
			});
		return visit(this);
	}

	/** Check the latest formula, again when it or what it uses changed */
	private compile(): Compiled {
		const parsed = this.parse();
		const inputs = parsed.paths.map((path) => findInput(this.data.entries, this.name, path));
		// Checked first, reading the units of computed inputs compiles them
		const cyclic = this.dependsOnItself();
		const key = cyclic
			? 'cycle'
			: JSON.stringify([
					unitMetadata(this.logged),
					...inputs.map((input) =>
						input === undefined
							? null
							: [input.kind, inferUnit(input)?.label, input instanceof ComputedEntry ? input.problem : undefined],
					),
				]);
		const last = this.compiled;
		if (last?.parsed === parsed && last.key === key && inputs.every((input, index) => input === last.inputs[index])) {
			return last;
		}
		const compiled = { parsed, inputs, key, problem: undefined, unit: undefined, evaluator: undefined };
		this.compiled = { ...compiled, problem: this.findProblem(parsed, inputs, cyclic) };
		if (this.compiled.problem !== undefined || parsed.formula === undefined) {
			return this.compiled;
		}

		const plan = check(parsed.formula, {
			units: (path) => {
				const input = findInput(this.data.entries, this.name, path);
				return input && inferUnit(input);
			},
			unit: unitMetadata(this.logged),
		});
		const [error] = plan.errors;
		this.compiled =
			error === undefined
				? {
						...compiled,
						// Numbers without a unit have an empty label
						unit: plan.unit?.label === '' ? undefined : plan.unit?.label,
						evaluator: createEvaluator(plan, { gaps: this.data.gaps }),
					}
				: { ...compiled, problem: error.message };
		return this.compiled;
	}

	private findProblem(parsed: Parsed, inputs: readonly (Entry | undefined)[], cyclic: boolean): string | undefined {
		if (parsed.problem !== undefined) {
			return parsed.problem;
		}
		if (cyclic) {
			return 'It depends on itself.';
		}
		for (const [index, input] of inputs.entries()) {
			if (input === undefined) {
				return `\`${parsed.paths[index]}\` isn't in this source.`;
			}
			if (input instanceof ComputedEntry && input.problem !== undefined) {
				return `\`${input.name}\` can't be calculated.`;
			}
			// Numeric entries always have `NumberSamples`, see `createSamples()`
			if (input.kind !== 'number') {
				return `\`${input.name}\` isn't a number.`;
			}
		}
		return undefined;
	}
}
