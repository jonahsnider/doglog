import { builtInFunctions, roundingFunctions, type FormulaFunction, type FormulaStruct } from './functions.ts';
import type { CompiledPlan, PlanNode } from './nodes.ts';
import { type Expression, type Formula, type FormulaError, isComparison, type Span } from './syntax.ts';
import { describeUnit, noUnit, parseUnit, sameDimension, type Unit, unitOf } from './units.ts';

/** What a formula's values are, booleans are 1 for true and 0 for false. A formula's result is never a string, and can be a struct, see `Plan.struct`. */
export type ValueType = 'number' | 'boolean' | 'string';

export type CheckOptions = {
	/** The unit of an entry by its path, which starts with `/`, ex. from its metadata. `undefined` when it isn't known. */
	readonly units?: (path: string) => Unit | string | undefined;
	/** The type of an entry by its path, numbers when `undefined`. A string entry's samples are strings. */
	readonly types?: (path: string) => ValueType | undefined;
	/** The unit to convert the result to */
	readonly unit?: Unit | string;
	/** Functions to add to the built-in ones, see `defineFunction()` */
	readonly functions?: readonly FormulaFunction[];
};

/** A checked formula to evaluate with `createEvaluator()` */
export type Plan = {
	/** Paths of the entries the formula uses, each starting with `/` */
	readonly inputs: readonly string[];
	/** The result's unit, `undefined` when it isn't known or the result is a boolean or a struct */
	readonly unit: Unit | undefined;
	readonly type: ValueType | 'struct';
	/** The struct the result is when `type` is `struct` */
	readonly struct?: FormulaStruct;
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
	readonly type: ValueType;
};

const kelvin = parseUnit('K')!;
const radian = parseUnit('rad')!;
/** Functions that work with units that have an offset like `°C` */
const offsetFunctions = new Set(['min', 'max', 'clamp', 'avg_over_time', 'min_over_time', 'max_over_time']);
const offsetMessage =
	'°C and °F can only be added, subtracted, compared, or passed to min(), max(), clamp(), rounding functions, or the _over_time() functions';
const isMissing = (values: readonly number[]) => values.some((value) => Number.isNaN(value));
const tests = {
	'<': (a: number, b: number) => a < b,
	'<=': (a: number, b: number) => a <= b,
	'>': (a: number, b: number) => a > b,
	'>=': (a: number, b: number) => a >= b,
	'==': (a: number, b: number) => a === b,
	'!=': (a: number, b: number) => a !== b,
	'&&': (a: number, b: number) => a !== 0 && b !== 0,
	'||': (a: number, b: number) => a !== 0 || b !== 0,
};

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
	// Strings are compared by an ID, see `CompiledPlan`
	const strings = new Map<string, number>();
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

	const expectType = (args: readonly Checked[], type: ValueType, span: Span, what: string) => {
		const wrong = args.find((arg) => arg.type !== type);
		if (wrong !== undefined) {
			let message = `Only true or false values can be ${what}.`;
			if (type === 'string') {
				message = `Only text can be ${what}.`;
			} else if (wrong.type === 'string') {
				message = `Text can't be ${what}, only compared with == or !=, or passed to text functions like contains().`;
			} else if (type === 'number') {
				message = `True or false values can't be ${what}.`;
			}
			throw new CheckError('type', message, span);
		}
	};

	/** A node that's 1 when `test` is true for its children, 0 when it's false, and missing when one of them is */
	const addTest = (children: readonly number[], test: (a: number, b: number) => boolean) =>
		addMap(children, (args) => (isMissing(args) ? Number.NaN : Number(test(args[0]!, args[1]!))));

	const visit = (expression: Expression): Checked => {
		switch (expression.type) {
			case 'number': {
				const unit = expression.unit === undefined ? undefined : parseUnitText(expression.unit, expression);
				const value = unit === undefined ? expression.value : expression.value * unit.scale + unit.offset;
				return { node: add({ kind: 'constant', value, inputs: [] }), unit, bare: unit === undefined, type: 'number' };
			}
			case 'boolean':
				return {
					node: add({ kind: 'constant', value: Number(expression.value), inputs: [] }),
					unit: undefined,
					bare: false,
					type: 'boolean',
				};
			case 'string': {
				let id = strings.get(expression.value);
				if (id === undefined) {
					id = strings.size;
					strings.set(expression.value, id);
				}
				return { node: add({ kind: 'constant', value: id, inputs: [] }), unit: undefined, bare: false, type: 'string' };
			}
			case 'entry': {
				let input = inputs.indexOf(expression.path);
				if (input === -1) {
					input = inputs.push(expression.path) - 1;
				}
				const type = options.types?.(expression.path) ?? 'number';
				if (type !== 'number') {
					if (expression.unit !== undefined) {
						const what = type === 'boolean' ? 'true or false' : 'text';
						throw new CheckError('type', `\`${expression.path}\` is ${what}, it can't have a unit.`, expression);
					}
					const node = add({ kind: 'input', input, scale: 1, offset: 0, inputs: [input] });
					return { node, unit: undefined, bare: false, type };
				}
				const given = options.units?.(expression.path);
				const unit =
					expression.unit === undefined
						? typeof given === 'string'
							? parseUnit(given)
							: given
						: parseUnitText(expression.unit, expression);
				const node = add({ kind: 'input', input, scale: unit?.scale ?? 1, offset: unit?.offset ?? 0, inputs: [input] });
				return { node, unit, bare: false, type: 'number' };
			}
			case 'name': {
				const checked = names.get(expression.name);
				if (checked === undefined) {
					throw new CheckError(
						'undefined-name',
						`\`${expression.name}\` isn't defined. Entries are written with dots, ex. Drive.Velocity, or in backticks.`,
						expression,
					);
				}
				return checked;
			}
			case 'negate': {
				const operand = visit(expression.operand);
				expectType([operand], 'number', expression, 'negated with -');
				rejectOffset([operand], expression);
				return { ...operand, node: addMap([operand.node], ([value]) => -value!) };
			}
			case 'not': {
				const operand = visit(expression.operand);
				expectType([operand], 'boolean', expression, 'negated with !');
				return {
					...operand,
					node: addMap([operand.node], ([value]) => (isMissing([value!]) ? Number.NaN : Number(value === 0))),
				};
			}
			case 'binary':
				return visitBinary(expression);
			case 'in':
				return visitIn(expression);
			case 'conditional':
				return visitConditional(expression);
			case 'call':
				return visitCall(expression);
		}
	};

	const visitBinary = (expression: Extract<Expression, { type: 'binary' }>): Checked => {
		const left = visit(expression.left);
		const right = visit(expression.right);
		const bare = left.bare && right.bare;
		const { operator } = expression;
		if (operator === '&&' || operator === '||') {
			expectType([left, right], 'boolean', expression, `combined with ${operator}`);
			const node = addTest([left.node, right.node], tests[operator]);
			return { node, unit: undefined, bare: false, type: 'boolean' };
		}
		if ((operator === '==' || operator === '!=') && left.type !== 'number' && left.type === right.type) {
			const node = addTest([left.node, right.node], tests[operator]);
			return { node, unit: undefined, bare: false, type: 'boolean' };
		}
		if (left.type === 'string' || right.type === 'string') {
			const message = isComparison(operator)
				? 'Text can only be compared with other text, using == or !=.'
				: `Text can't be used with ${operator}, only compared with == or !=.`;
			throw new CheckError('type', message, expression);
		}
		if (left.type === 'boolean' || right.type === 'boolean') {
			const message = isComparison(operator)
				? `A true or false value can only be compared with another one.`
				: `True or false values can't be used with ${operator}.`;
			throw new CheckError('type', message, expression);
		}
		if (isComparison(operator)) {
			const same = sameUnits([left, right], expression, "Can't compare", false);
			const node = addTest(same.nodes, tests[operator]);
			return { node, unit: undefined, bare: false, type: 'boolean' };
		}
		switch (operator) {
			case '+':
			case '-': {
				const verb = expression.operator === '+' ? 'add' : 'subtract';
				const same = sameUnits([left, right], expression, `Can't ${verb}`, true);
				const [a, b] = same.nodes as [number, number];
				const node = addMap([a, b], expression.operator === '+' ? ([x, y]) => x! + y! : ([x, y]) => x! - y!);
				// Values with an offset are in kelvin once they're added, ex. the difference of two temperatures
				const unit = same.unit !== undefined && same.unit.offset !== 0 ? kelvin : same.unit;
				return { node, unit: bare ? undefined : unit, bare, type: 'number' };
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
				return { node, unit: bare ? undefined : unit, bare, type: 'number' };
			}
			case '%': {
				rejectOffset([left, right], expression);
				const same = sameUnits([left, right], expression, "Can't take the remainder of", true);
				const node = addMap(same.nodes, ([x, y]) => x! % y!);
				return { node, unit: bare ? undefined : same.unit, bare, type: 'number' };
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
				return { node: addMap([left.node, right.node], ([x, y]) => x! ** y!), unit, bare, type: 'number' };
			}
		}
	};

	const visitIn = (expression: Extract<Expression, { type: 'in' }>): Checked => {
		const value = visit(expression.value);
		const list = expression.list.map(visit);
		if (list.some(({ type }) => type !== value.type)) {
			throw new CheckError(
				'type',
				'A list must only have values of the same type as what is looked for in it, ex. all text.',
				expression,
			);
		}
		// Compared like `==`, so numbers are converted to the first known unit
		const nodes =
			value.type === 'number'
				? sameUnits([value, ...list], expression, "Can't compare", false).nodes
				: [value.node, ...list.map(({ node }) => node)];
		const node = addMap(nodes, (args) => (isMissing(args) ? Number.NaN : Number(args.slice(1).includes(args[0]!))));
		return { node, unit: undefined, bare: false, type: 'boolean' };
	};

	const visitConditional = (expression: Extract<Expression, { type: 'conditional' }>): Checked => {
		const condition = visit(expression.condition);
		expectType([condition], 'boolean', expression.condition, 'used as a condition');
		const ifTrue = visit(expression.ifTrue);
		const ifFalse = visit(expression.ifFalse);
		if (ifTrue.type !== ifFalse.type) {
			throw new CheckError(
				'type',
				'Both results of a conditional must be numbers, true or false values, or text.',
				expression,
			);
		}
		// Only the chosen result's value counts, so the other one being missing doesn't make it missing
		const choose = ([test, whenTrue, whenFalse]: readonly number[]) =>
			Number.isNaN(test!) ? Number.NaN : test === 0 ? whenFalse! : whenTrue!;
		if (ifTrue.type !== 'number') {
			const node = addMap([condition.node, ifTrue.node, ifFalse.node], choose);
			return { node, unit: undefined, bare: false, type: ifTrue.type };
		}
		const bare = ifTrue.bare && ifFalse.bare;
		const same = sameUnits([ifTrue, ifFalse], expression, "A conditional can't choose between", false);
		const node = addMap([condition.node, ...same.nodes], choose);
		return { node, unit: bare ? undefined : same.unit, bare, type: 'number' };
	};

	const findFunction = (expression: Extract<Expression, { type: 'call' }>): FormulaFunction => {
		const definition = functions.get(expression.name);
		if (definition === undefined) {
			const nameSpan = { from: expression.from, to: expression.from + expression.name.length };
			throw new CheckError('unknown-function', `\`${expression.name}\` isn't a function.`, nameSpan);
		}
		return definition;
	};

	const visitArguments = (expression: Extract<Expression, { type: 'call' }>, definition: FormulaFunction) => {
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
		return expression.arguments.map(visit);
	};

	const visitCall = (expression: Extract<Expression, { type: 'call' }>): Checked => {
		const definition = findFunction(expression);
		if ('struct' in definition) {
			throw new CheckError(
				'type',
				`A ${definition.struct.name} can only be the result, on the formula's last line.`,
				expression,
			);
		}
		const args = visitArguments(expression, definition);
		if ('applyText' in definition) {
			return visitTextCall(expression, definition, args);
		}
		const count = args.length;
		const either = (index: number) => definition.booleans?.includes(index) === true;
		const condition = (index: number) => definition.conditions?.includes(index) === true;
		expectType(
			args.filter((_, index) => !either(index) && !condition(index)),
			'number',
			expression,
			`passed to ${definition.name}()`,
		);
		expectType(
			args.filter((_, index) => condition(index)),
			'boolean',
			expression,
			`passed to ${definition.name}()`,
		);
		for (const index of definition.constants ?? []) {
			if (index < count && constantOf(args[index]!.node) === undefined) {
				throw new CheckError(
					'arguments',
					`Argument ${index + 1} of ${definition.name}() can't use entries.`,
					expression.arguments[index]!,
				);
			}
		}
		const bare = args.every((arg) => arg.bare);
		const type = definition.result ?? 'number';
		const rounding = roundingFunctions.find((fn) => fn === definition);
		if (rounding !== undefined) {
			const decimals = args[1] === undefined ? 0 : constantOf(args[1].node)!;
			if (args[1]?.unit !== undefined && !sameDimension(args[1].unit, noUnit)) {
				throw new CheckError('unit', 'The number of decimal places must have no unit.', expression.arguments[1]!);
			}
			if (!Number.isInteger(decimals) || decimals < 0) {
				throw new CheckError(
					'arguments',
					'The number of decimal places must be a nonnegative integer.',
					expression.arguments[1]!,
				);
			}
			const input = args[0]!;
			const unit = input.unit !== undefined && sameDimension(input.unit, noUnit) ? noUnit : input.unit;
			return { ...input, unit, node: addMap([input.node], rounding.inUnit(unit ?? noUnit, decimals)) };
		}
		if (!offsetFunctions.has(definition.name)) {
			rejectOffset(args, expression);
		}
		let children = args.map(({ node }) => node);
		let units = args.map(({ unit, bare: argBare, type: argType }) =>
			argBare || argType === 'boolean' ? noUnit : unit,
		);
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
			if (type === 'boolean') {
				return { node: addMap(children, definition.apply), unit: undefined, bare: false, type };
			}
			return { node: addMap(children, definition.apply), unit: bare ? undefined : result, bare, type };
		}
		if (children.every((child) => nodes[child]!.inputs.length === 0)) {
			throw new CheckError('no-entries', `${definition.name}() needs a value from an entry.`, expression);
		}
		const node = add({
			kind: 'state',
			children,
			create: definition.create,
			ignoresMaxGap: definition.ignoresMaxGap === true,
			inputs: inputsOf(children),
		});
		return { node, unit: type === 'boolean' ? undefined : result, bare: false, type };
	};

	const visitTextCall = (
		expression: Extract<Expression, { type: 'call' }>,
		definition: Extract<FormulaFunction, { applyText: unknown }>,
		args: readonly Checked[],
	): Checked => {
		expectType(args, 'string', expression, `passed to ${definition.name}()`);
		const type = definition.result ?? 'number';
		const unit = type === 'boolean' ? undefined : noUnit;
		const children = args.map(({ node }) => node);
		const constants = children.map(constantOf);
		if (constants.every((value) => value !== undefined)) {
			// IDs are given in order, see `strings`
			const texts = [...strings.keys()];
			const value = definition.applyText(constants.map((id) => texts[id]!));
			return { node: add({ kind: 'constant', value, inputs: [] }), unit, bare: false, type };
		}
		const node = add({ kind: 'text', children, apply: definition.applyText, inputs: inputsOf(children) });
		return { node, unit, bare: false, type };
	};

	/** The node of each field of a struct the result makes, in the order of its `fields`, see `FormulaStruct` */
	const visitStruct = (
		expression: Extract<Expression, { type: 'call' }>,
		definition: Extract<FormulaFunction, { struct: FormulaStruct }>,
	): number[] => {
		const { struct } = definition;
		const args = visitArguments(expression, definition);
		expectType(args, 'number', expression, `passed to ${struct.name}()`);
		const values = args.map(({ node, unit, bare }, index) => {
			const field = struct.arguments[index]!;
			const span = expression.arguments[index]!;
			// Numbers written without a unit, and values whose unit isn't known, are in the field's unit
			if (bare) {
				return node;
			}
			if (unit === undefined) {
				if (sameDimension(field, radian)) {
					throw new CheckError(
						'unit',
						`Argument ${index + 1} of ${struct.name}() needs an angle with a known unit, ex. \`Gyro/Yaw\`[deg].`,
						span,
					);
				}
				return node;
			}
			if (!sameDimension(unit, field)) {
				throw new CheckError(
					'unit',
					`Argument ${index + 1} of ${struct.name}() needs ${describeUnit(field)}, not ${describeUnit(unit)}.`,
					span,
				);
			}
			return node;
		});
		const { build } = struct;
		if (build === undefined) {
			return values;
		}
		return struct.fields.map((_, field) => addMap(values, (fieldArgs) => build(fieldArgs)[field]!));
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
		const resultCall = formula.result.type === 'call' ? formula.result : undefined;
		const structFunction = resultCall && functions.get(resultCall.name);
		if (resultCall !== undefined && structFunction !== undefined && 'struct' in structFunction) {
			const fields = visitStruct(resultCall, structFunction);
			if (inputsOf(fields).length === 0) {
				throw new CheckError('no-entries', 'A formula needs at least one entry.', resultCall);
			}
			if (options.unit !== undefined) {
				const label = typeof options.unit === 'string' ? options.unit : options.unit.label;
				throw new CheckError(
					'type',
					`The result is a ${structFunction.struct.name}, it can't be in ${label}.`,
					resultCall,
				);
			}
			const plan: Plan = { inputs, unit: undefined, type: 'struct', struct: structFunction.struct, errors: [] };
			compiledPlans.set(plan, { nodes, inputCount: inputs.length, scale: 1, offset: 0, strings, fields });
			return plan;
		}
		const result = visit(formula.result);
		if (result.type === 'string') {
			throw new CheckError(
				'type',
				'The result is text, compare it to get true or false, ex. Shooter.State == "SCORE".',
				formula.result,
			);
		}
		if (nodes[result.node]!.inputs.length === 0) {
			throw new CheckError('no-entries', 'A formula needs at least one entry.', formula.result);
		}
		// The result is the last node
		if (result.node !== nodes.length - 1) {
			addMap([result.node], ([value]) => value!);
		}

		let unit = result.unit;
		const wanted = typeof options.unit === 'string' ? parseUnit(options.unit) : options.unit;
		if (wanted !== undefined && result.type === 'boolean') {
			throw new CheckError('type', `The result is true or false, it can't be in ${wanted.label}.`, formula.result);
		}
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
		const plan: Plan = { inputs, unit, type: result.type, errors: [] };
		compiledPlans.set(plan, { nodes, inputCount: inputs.length, scale, offset, strings });
		return plan;
	} catch (error) {
		if (error instanceof CheckError) {
			return { inputs, unit: undefined, type: 'number', errors: [error.error] };
		}
		throw error;
	}
}
