// oxlint-disable max-lines -- Checking a formula against its inputs and calculating it share the inputs' state
import {
	check,
	createEvaluator,
	type Evaluator,
	type Expression,
	type Formula,
	type FormulaStruct,
	normalizePath,
	parse,
	type Series,
	type ValueType,
} from '@team581/log-formula';
import { originalEntry } from './alias-entry';
import type { DataSet } from '@/data/data-set';
import type { Entry } from '@/data/data-store';
import { type EntryKind, formulaType } from '@doglog/dashboards/data/entry-kind';
import { createSamples, findEntry, NumberSamples, type Samples } from '@/data/samples';
import { inferUnit } from '@doglog/dashboards/data/units';

/**
 * The entry named `name` for widgets to show, see `findEntry()`. Computed entries that can't be calculated are missing,
 * see the computed-entries spec.
 */
export function findShownEntry(entries: ReadonlyMap<string, Entry>, name: string): Entry | undefined {
	const entry = findEntry(entries, name);
	const original = originalEntry(entry);
	return original instanceof ComputedEntry && original.problem !== undefined ? undefined : entry;
}

/**
 * The entry a path in the formula of the entry named `formula` uses. Robot code logs keys relative to where its telemetry
 * is published, ex. `/Telemetry` in NetworkTables, so a path that isn't an entry is looked up under each folder the
 * formula entry is in, outermost first.
 */
export function findInput<T>(entries: ReadonlyMap<string, T>, formula: string, path: string): T | undefined {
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
		case 'not':
			addEntryPaths(expression.operand, paths);
			break;
		case 'binary':
			addEntryPaths(expression.left, paths);
			addEntryPaths(expression.right, paths);
			break;
		case 'in':
			addEntryPaths(expression.value, paths);
			for (const value of expression.list) {
				addEntryPaths(value, paths);
			}
			break;
		case 'conditional':
			addEntryPaths(expression.condition, paths);
			addEntryPaths(expression.ifTrue, paths);
			addEntryPaths(expression.ifFalse, paths);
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
	readonly type: ValueType | 'struct';
	/** The struct the result is when `type` is `struct` */
	readonly struct: FormulaStruct | undefined;
	readonly evaluator: Evaluator | undefined;
};

/** A boolean input's values as numbers, see `ComputedEntry.valuesOf()` */
type BooleanNumbers = { numbers: Float64Array<ArrayBuffer>; length: number; rewrites: number };

/** A string input's values, see `ComputedEntry.valuesOf()` */
type Strings = { values: string[]; rewrites: number };

/** How a formula reads an entry, `undefined` when it can't */
export function formulaInputType(entry: Entry | undefined): ValueType | undefined {
	switch (entry?.kind) {
		case 'number':
		case 'boolean':
		case 'string':
			return entry.kind;
		default:
			return undefined;
	}
}

function unitMetadata(metadata: Readonly<Record<string, unknown>>): string | undefined {
	const { unit } = metadata;
	return typeof unit === 'string' ? unit : undefined;
}

type StructObject = { [field: string]: number | StructObject };

/** A struct result's value from its fields' values, see `FormulaStruct` */
function structValue(struct: FormulaStruct, fields: Float64Array): StructObject {
	const value: StructObject = {};
	for (const [index, path] of struct.fields.entries()) {
		let parent = value;
		for (const key of path.slice(0, -1)) {
			const child = parent[key];
			parent = typeof child === 'object' ? child : (parent[key] = {});
		}
		parent[path.at(-1)!] = fields[index]!;
	}
	return value;
}

/**
 * A numeric, boolean, or struct entry calculated from other entries with a formula that was logged as a string entry
 * with `formulaProperty`, see the computed-entries spec. Values are calculated when they're read, and kept up to date
 * as inputs get samples.
 */
export class ComputedEntry implements Entry {
	readonly name: string;
	/** The logged formulas, the latest is used for the whole source */
	readonly formulas: Samples;
	/** The formula entry's own metadata, see `metadata` */
	logged: Readonly<Record<string, unknown>>;
	private readonly data: Pick<DataSet, 'entries' | 'gaps' | 'variables'>;
	private output: Samples = new NumberSamples();
	private readonly booleans = new Map<string, BooleanNumbers>();
	private readonly strings = new Map<string, Strings>();
	private parsed: Parsed | undefined;
	private compiled: Compiled | undefined;
	// What `output` was calculated with, and the `rewrites` of each input then
	private evaluated: Compiled | undefined;
	private readonly rewrites = new Map<string, number>();
	private copied = 0;
	private derived:
		| { from: Readonly<Record<string, unknown>>; unit: string; metadata: Record<string, unknown> }
		| undefined;

	/** Defined in the viewed dashboard instead of logged, see `DataSet.setDefinedFormulas()` */
	readonly defined: boolean;

	constructor(
		name: string,
		formulas: Samples,
		metadata: Readonly<Record<string, unknown>>,
		data: Pick<DataSet, 'entries' | 'gaps' | 'variables'>,
		defined = false,
	) {
		this.name = name;
		this.defined = defined;
		this.formulas = formulas;
		this.logged = metadata;
		this.data = data;
	}

	/** The latest formula's text, `undefined` until one is logged */
	get formula(): string | undefined {
		const value = this.formulas.value(this.formulas.length - 1);
		return typeof value === 'string' ? value : undefined;
	}

	/** A number, a boolean when its formula's result is true or false, or a struct */
	get kind(): EntryKind {
		return this.compile().type;
	}

	/** `formulaType`, or the struct's type when its formula's result is one, ex. `struct:Pose2d`, for widgets to take */
	get type(): string {
		const { struct } = this.compile();
		return struct === undefined ? formulaType : `struct:${struct.name}`;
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
			this.strings.clear();
			this.booleans.clear();
			this.restart();
			if (this.output instanceof NumberSamples === (compiled.type !== 'number')) {
				this.output = createSamples(compiled.type);
			}
		}
		const { evaluator } = compiled;
		if (evaluator === undefined) {
			return this.output;
		}

		const inputs: Record<string, Series> = {};
		let rewritten = false;
		for (const [index, path] of compiled.parsed.paths.entries()) {
			const samples = compiled.inputs[index]!.samples;
			inputs[path] = { timestamps: samples.timestamps, values: this.valuesOf(path, samples), length: samples.length };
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
		const { type, struct } = compiled;
		const stride = struct?.fields.length ?? 1;
		for (let index = this.copied; index < output.length; index++) {
			const time = output.timestamps[index]!;
			const value = output.values[index * stride]!;
			// A boolean or struct can't be missing, the previous value stays until the next one
			if (type === 'number') {
				this.output.push(time, value);
			} else if (struct !== undefined) {
				const fields = output.values.subarray(index * stride, (index + 1) * stride);
				if (!fields.some((field) => Number.isNaN(field))) {
					this.output.push(time, structValue(struct, fields));
				}
			} else if (!Number.isNaN(value)) {
				this.output.push(time, value === 1);
			}
		}
		this.copied = output.length;
		return this.output;
	}

	/** An input's values for the evaluator, booleans are 1 or 0 */
	private valuesOf(path: string, samples: Samples): ArrayLike<number | string> {
		// Numeric entries always have `NumberSamples`, see `createSamples()`
		if (samples instanceof NumberSamples) {
			return samples.numbers;
		}
		const kind = this.input(path)?.kind;
		if (kind === 'string') {
			let strings = this.strings.get(path);
			if (strings?.rewrites !== samples.rewrites || strings.values.length > samples.length) {
				strings = { values: [], rewrites: samples.rewrites };
				this.strings.set(path, strings);
			}
			for (let index = strings.values.length; index < samples.length; index++) {
				const value = samples.value(index);
				strings.values.push(typeof value === 'string' ? value : '');
			}
			return strings.values;
		}
		let booleans = this.booleans.get(path);
		if (booleans?.rewrites !== samples.rewrites || booleans.length > samples.length) {
			booleans = { numbers: new Float64Array(samples.length), length: 0, rewrites: samples.rewrites };
			this.booleans.set(path, booleans);
		}
		if (booleans.numbers.length < samples.length) {
			const grown = new Float64Array(samples.length * 2);
			grown.set(booleans.numbers.subarray(0, booleans.length));
			booleans.numbers = grown;
		}
		for (let index = booleans.length; index < samples.length; index++) {
			booleans.numbers[index] = samples.value(index) === true ? 1 : 0;
		}
		booleans.length = samples.length;
		return booleans.numbers;
	}

	private restart(): void {
		if (this.output.length > 0) {
			this.output.clear();
		}
		this.copied = 0;
	}

	private input(path: string) {
		const variable = this.defined ? this.data.variables.get(path) : undefined;
		return originalEntry(
			variable === undefined
				? findInput(this.data.entries, this.name, path)
				: (findEntry(this.data.entries, path) ?? variable),
		);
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
				const input = entry.input(path);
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
		const inputs = parsed.paths.map((path) => this.input(path));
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
		const compiled = {
			parsed,
			inputs,
			key,
			problem: undefined,
			unit: undefined,
			type: 'number',
			struct: undefined,
			evaluator: undefined,
		} as const;
		this.compiled = { ...compiled, problem: this.findProblem(parsed, inputs, cyclic) };
		if (this.compiled.problem !== undefined || parsed.formula === undefined) {
			return this.compiled;
		}

		const plan = check(parsed.formula, {
			units: (path) => {
				const input = this.input(path);
				return input && inferUnit(input);
			},
			types: (path) => formulaInputType(this.input(path)),
			unit: unitMetadata(this.logged),
		});
		const [error] = plan.errors;
		this.compiled =
			error === undefined
				? {
						...compiled,
						// Numbers without a unit have an empty label
						unit: plan.unit?.label === '' ? undefined : plan.unit?.label,
						type: plan.type,
						struct: plan.struct,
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
			if (formulaInputType(input) === undefined) {
				return `\`${input.name}\` isn't a number, true or false, or text.`;
			}
		}
		return undefined;
	}
}
