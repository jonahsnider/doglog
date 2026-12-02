import { builtInFunctions, type FormulaFunction } from './functions.ts';
import type { CompiledPlan, PlanNode } from './nodes.ts';
import type { Expression, Formula, FormulaError, Span } from './syntax.ts';
import { describeUnit, noUnit, parseUnit, sameDimension, type Unit, unitOf } from './units.ts';

export type CheckOptions = {
	/** The unit of an entry by its path, which starts with `/`, ex. from its metadata. `undefined` when it isn't known. */
	readonly units?: (path: string) => Unit | string | undefined;
	/** The unit to convert the result to */
	readonly unit?: Unit | string;
	/** Functions to add to the built-in ones, see `defineFunction()` */
	readonly functions?: readonly FormulaFunction[];
};

/** A checked formula to evaluate with `createEvaluator()` */
export type Plan = {
	/** Paths of the entries the formula uses, each starting with `/` */
	readonly inputs: readonly string[];
	/** The result's unit, `undefined` when it isn't known */
	readonly unit: Unit | undefined;
	/** Why it can't be evaluated, empty when it can */
	readonly errors: readonly FormulaError[];
};

/** The nodes of each plan without errors, kept out of the public type */
export const compiledPlans = new WeakMap<Plan, CompiledPlan>();

class CheckError extends Error {
	readonly error: FormulaError;

	constructor(code: FormulaError['code'], message: string, span: Span) {
		super(message);
		this.error = { code, message, from: span.from, to: span.to };
	}
}

/** A checked expression */
type Checked = {
	readonly node: number;
	/** `undefined` when it isn't known */
	readonly unit: Unit | undefined;
	/** Whether it's only numbers written without a unit, which take the unit of what they're combined with */
	readonly bare: boolean;
};

const kelvin = parseUnit('K')!;
/** Functions that compare values, which work with units that have an offset like `°C` */
const comparisons = new Set(['min', 'max', 'clamp']);
const offsetMessage = '°C and °F can only be added, subtracted, or compared with min(), max(), or clamp()';

/** Check a parsed formula's names, functions, and units, see `docs/language.md` */
export function check(formula: Formula, options: CheckOptions = {}): Plan {
	const functions = new Map(builtInFunctions.map((definition) => [definition.name, definition]));
	for (const definition of options.functions ?? []) {
		if (functions.has(definition.name)) {
			throw new Error(`${definition.name}() is already a function`);
		}
		functions.set(definition.name, definition);
	}

	const nodes: PlanNode[] = [];
	const inputs: string[] = [];
	const names = new Map<string, Checked>();

	const add = (node: PlanNode): number => nodes.push(node) - 1;
	const inputsOf = (children: readonly number[]) =>
		[...new Set(children.flatMap((child) => nodes[child]!.inputs))].toSorted((a, b) => a - b);
	const constantOf = (node: number) => {
		const found = nodes[node]!;
		return found.kind === 'constant' ? found.value : undefined;
	};
	/** A node applying `apply` to `children`, or a constant when they're all constants */
	const addMap = (children: readonly number[], apply: (args: readonly number[]) => number): number => {
		const constants = children.map(constantOf);
		if (constants.every((value) => value !== undefined)) {
			return add({ kind: 'constant', value: apply(constants), inputs: [] });
		}
		return add({ kind: 'map', children, apply, inputs: inputsOf(children) });
	};
	const parseUnitText = (text: string, span: Span) => {
		const unit = parseUnit(text);
		if (unit === undefined) {
			throw new CheckError('unit', `\`${text}\` isn't a unit.`, span);
		}
		return unit;
	};
	const rejectOffset = (args: readonly Checked[], span: Span) => {
		if (args.some(({ unit }) => unit !== undefined && unit.offset !== 0)) {
			throw new CheckError('unit', `${offsetMessage}.`, span);
		}
	};

	/**
	 * Arguments that must measure the same thing, with unknown units read in the first known unit, as a difference when
	 * `delta` so `°C` offsets aren't added twice
	 */
	const sameUnits = (args: readonly Checked[], span: Span, what: string, delta: boolean) => {
		const first = args.find(({ unit, bare }) => unit !== undefined && !bare)?.unit;
		if (first === undefined) {
			return { nodes: args.map(({ node }) => node), unit: undefined };
		}
		for (const { unit, bare } of args) {
			if (unit !== undefined && !bare && !sameDimension(unit, first)) {
				throw new CheckError('unit', `${what} ${describeUnit(first)} and ${describeUnit(unit)}.`, span);
			}
		}
		const offset = delta ? 0 : first.offset;
		return {
			nodes: args.map(({ node, unit, bare }) =>
				unit === undefined || bare ? addMap([node], ([value]) => value! * first.scale + offset) : node,
			),
			unit: first,
		};
	};

	const visit = (expression: Expression): Checked => {
		switch (expression.type) {
			case 'number': {
				const unit = expression.unit === undefined ? undefined : parseUnitText(expression.unit, expression);
				const value = unit === undefined ? expression.value : expression.value * unit.scale + unit.offset;
				return { node: add({ kind: 'constant', value, inputs: [] }), unit, bare: unit === undefined };
			}
			case 'entry': {
				let input = inputs.indexOf(expression.path);
				if (input === -1) {
					input = inputs.push(expression.path) - 1;
				}
				const given = options.units?.(expression.path);
				const unit =
					expression.unit === undefined
						? typeof given === 'string'
							? parseUnit(given)
							: given
						: parseUnitText(expression.unit, expression);
				const node = add({ kind: 'input', input, scale: unit?.scale ?? 1, offset: unit?.offset ?? 0, inputs: [input] });
				return { node, unit, bare: false };
			}
			case 'name': {
				const checked = names.get(expression.name);
				if (checked === undefined) {
					throw new CheckError('undefined-name', `\`${expression.name}\` isn't defined.`, expression);
				}
				return checked;
			}
			case 'negate': {
				const operand = visit(expression.operand);
				rejectOffset([operand], expression);
				return { ...operand, node: addMap([operand.node], ([value]) => -value!) };
			}
			case 'binary':
				return visitBinary(expression);
			case 'call':
				return visitCall(expression);
		}
	};

	const visitBinary = (expression: Extract<Expression, { type: 'binary' }>): Checked => {
		const left = visit(expression.left);
		const right = visit(expression.right);
		const bare = left.bare && right.bare;
		switch (expression.operator) {
			case '+':
			case '-': {
				const verb = expression.operator === '+' ? 'add' : 'subtract';
				const same = sameUnits([left, right], expression, `Can't ${verb}`, true);
				const [a, b] = same.nodes as [number, number];
				const node = addMap([a, b], expression.operator === '+' ? ([x, y]) => x! + y! : ([x, y]) => x! - y!);
				// Values with an offset are in kelvin once they're added, ex. the difference of two temperatures
				const unit = same.unit !== undefined && same.unit.offset !== 0 ? kelvin : same.unit;
				return { node, unit: bare ? undefined : unit, bare };
			}
			case '*':
			case '/': {
				rejectOffset([left, right], expression);
				const sign = expression.operator === '*' ? 1 : -1;
				const known = (side: Checked) => (side.bare ? noUnit : side.unit);
				const [a, b] = [known(left), known(right)];
				const unit =
					a === undefined || b === undefined
						? undefined
						: unitOf([...a.factors, ...b.factors.map(([symbol, power]): [string, number] => [symbol, power * sign])]);
				const node = addMap([left.node, right.node], sign === 1 ? ([x, y]) => x! * y! : ([x, y]) => x! / y!);
				return { node, unit: bare ? undefined : unit, bare };
			}
			case '^': {
				rejectOffset([left, right], expression);
				if (!right.bare && right.unit !== undefined && !sameDimension(right.unit, noUnit)) {
					throw new CheckError(
						'unit',
						`A power needs a number without a unit, not ${describeUnit(right.unit)}.`,
						expression.right,
					);
				}
				let unit: Unit | undefined = left.bare ? undefined : left.unit;
				if (unit !== undefined && unit.factors.length > 0) {
					const power = constantOf(right.node);
					if (power === undefined || !Number.isInteger(power)) {
						throw new CheckError('unit', `A value with a unit can only be raised to a whole number.`, expression.right);
					}
					unit = unitOf(unit.factors.map(([symbol, exponent]) => [symbol, exponent * power]));
				}
				return { node: addMap([left.node, right.node], ([x, y]) => x! ** y!), unit, bare };
			}
		}
	};

	const visitCall = (expression: Extract<Expression, { type: 'call' }>): Checked => {
		const nameSpan = { from: expression.from, to: expression.from + expression.name.length };
		const definition = functions.get(expression.name);
		if (definition === undefined) {
			throw new CheckError('unknown-function', `\`${expression.name}\` isn't a function.`, nameSpan);
		}
		const count = expression.arguments.length;
		const { min, max } =
			typeof definition.arguments === 'number'
				? { min: definition.arguments, max: definition.arguments }
				: { min: definition.arguments.min, max: definition.arguments.max ?? Number.POSITIVE_INFINITY };
		if (count < min || count > max) {
			const expected =
				min === max ? String(min) : max === Number.POSITIVE_INFINITY ? `at least ${min}` : `${min} to ${max}`;
			throw new CheckError(
				'arguments',
				`${definition.name}() takes ${expected} argument${expected === '1' ? '' : 's'}, not ${count}.`,
				expression,
			);
		}
		const args = expression.arguments.map(visit);
		const bare = args.every((arg) => arg.bare);
		if (!comparisons.has(definition.name)) {
			rejectOffset(args, expression);
		}
		let children = args.map(({ node }) => node);
		let units = args.map(({ unit, bare: argBare }) => (argBare ? noUnit : unit));
		if (definition.sameDimension) {
			const same = sameUnits(args, expression, `${definition.name}() can't combine`, false);
			children = same.nodes;
			units = units.map(() => same.unit);
		}
		const result = definition.unit === undefined ? units[0] : definition.unit(units);
		if (typeof result === 'string') {
			throw new CheckError('unit', result.endsWith('.') ? result : `${result}.`, expression);
		}
		if ('apply' in definition) {
			return { node: addMap(children, definition.apply), unit: bare ? undefined : result, bare };
		}
		if (children.every((child) => nodes[child]!.inputs.length === 0)) {
			throw new CheckError('no-entries', `${definition.name}() needs a value from an entry.`, expression);
		}
		const node = add({ kind: 'state', children, create: definition.create, inputs: inputsOf(children) });
		return { node, unit: result, bare: false };
	};

	try {
		for (const definition of formula.definitions) {
			const span = { from: definition.from, to: definition.from + definition.name.length };
			if (names.has(definition.name) || functions.has(definition.name)) {
				const what = functions.has(definition.name) ? 'a function' : 'already defined';
				throw new CheckError('duplicate-name', `\`${definition.name}\` is ${what}.`, span);
			}
			names.set(definition.name, visit(definition.value));
		}
		const result = visit(formula.result);
		if (nodes[result.node]!.inputs.length === 0) {
			throw new CheckError('no-entries', 'A formula needs at least one entry.', formula.result);
		}
		// The result is the last node
		if (result.node !== nodes.length - 1) {
			addMap([result.node], ([value]) => value!);
		}

		let unit = result.unit;
		const wanted = typeof options.unit === 'string' ? parseUnit(options.unit) : options.unit;
		if (wanted !== undefined) {
			if (unit !== undefined && !sameDimension(unit, wanted)) {
				throw new CheckError(
					'unit',
					`The result is ${describeUnit(unit)}, which can't be converted to ${wanted.label}.`,
					formula.result,
				);
			}
			unit = wanted;
		}
		const scale = result.unit === undefined ? 1 : (unit?.scale ?? 1);
		const offset = result.unit === undefined ? 0 : (unit?.offset ?? 0);
		const plan: Plan = { inputs, unit, errors: [] };
		compiledPlans.set(plan, { nodes, inputCount: inputs.length, scale, offset });
		return plan;
	} catch (error) {
		if (error instanceof CheckError) {
			return { inputs, unit: undefined, errors: [error.error] };
		}
		throw error;
	}
}
