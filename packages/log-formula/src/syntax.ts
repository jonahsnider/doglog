import type { SyntaxNode } from '@lezer/common';
import { parser } from './parser.ts';
import { parseUnit } from './units.ts';

/** Where something is in a formula's text, in UTF-16 code units */
export type Span = { readonly from: number; readonly to: number };

/** A number, ex. `2` or `2[in]` */
export type NumberLiteral = Span & { readonly type: 'number'; readonly value: number; readonly unit?: string };

/** Text in double quotes, ex. `"SCORE"` */
export type StringLiteral = Span & { readonly type: 'string'; readonly value: string };

/** `true` or `false` */
export type BooleanLiteral = Span & { readonly type: 'boolean'; readonly value: boolean };

/** An entry by its path, which always starts with `/`, with an optional unit */
export type EntryReference = Span & { readonly type: 'entry'; readonly path: string; readonly unit?: string };

/** A name defined on an earlier line */
export type NameReference = Span & { readonly type: 'name'; readonly name: string };

export type Call = Span & { readonly type: 'call'; readonly name: string; readonly arguments: readonly Expression[] };

export type Negation = Span & { readonly type: 'negate'; readonly operand: Expression };

/** `!x` or `not x` */
export type Not = Span & { readonly type: 'not'; readonly operand: Expression };

export type ComparisonOperator = '<' | '<=' | '>' | '>=' | '==' | '!=';

/** Logical operators in canonical form, `and` and `or` are read as `&&` and `||` */
export type LogicalOperator = '&&' | '||';

export type BinaryOperator = '+' | '-' | '*' | '/' | '%' | '^' | ComparisonOperator | LogicalOperator;

export type BinaryOperation = Span & {
	readonly type: 'binary';
	readonly operator: BinaryOperator;
	readonly left: Expression;
	readonly right: Expression;
};

/** `value in [a, b, …]`, whether `value` equals one of the list's values */
export type InList = Span & { readonly type: 'in'; readonly value: Expression; readonly list: readonly Expression[] };

/** `condition ? ifTrue : ifFalse` */
export type Conditional = Span & {
	readonly type: 'conditional';
	readonly condition: Expression;
	readonly ifTrue: Expression;
	readonly ifFalse: Expression;
};

export type Expression =
	| NumberLiteral
	| StringLiteral
	| BooleanLiteral
	| EntryReference
	| NameReference
	| Call
	| Negation
	| Not
	| BinaryOperation
	| InList
	| Conditional;

/** A line that names a value, ex. `gyro = 2 * x` */
export type Definition = Span & { readonly name: string; readonly value: Expression };

/** A parsed formula, see `parse()` */
export type Formula = { readonly definitions: readonly Definition[]; readonly result: Expression };

/** Why a formula can't be used, and where in its text */
export type FormulaError = Span & {
	readonly code:
		| 'syntax'
		| 'unknown-function'
		| 'arguments'
		| 'unit'
		| 'type'
		| 'undefined-name'
		| 'duplicate-name'
		| 'no-entries';
	readonly message: string;
};

export type ParseResult =
	| { readonly formula: Formula; readonly errors: readonly [] }
	| { readonly formula: undefined; readonly errors: readonly FormulaError[] };

const comparisonOperators: ReadonlySet<string> = new Set<ComparisonOperator>(['<', '<=', '>', '>=', '==', '!=']);
const words: Readonly<Record<string, LogicalOperator>> = { and: '&&', or: '||' };
const chainMessage = "Comparisons can't be chained, ex. write `a < b && b < c`.";

/** Whether `operator` compares two values, giving true or false */
export function isComparison(operator: BinaryOperator): operator is ComparisonOperator {
	return comparisonOperators.has(operator);
}

class ParseError extends Error {
	readonly span: Span;

	constructor(message: string, span: Span) {
		super(message);
		this.span = span;
	}
}

/** An entry's path with a leading `/` */
export function normalizePath(path: string): string {
	return path.startsWith('/') ? path : `/${path}`;
}

/** Parse a formula's text, see `docs/language.md` */
export function parse(text: string): ParseResult {
	const tree = parser.parse(text);
	const cursor = tree.cursor();
	do {
		if (cursor.type.isError) {
			const { from } = cursor;
			const to = Math.max(cursor.to, Math.min(from + 1, text.length));
			const found = text.slice(from, to).trim();
			const message = found === '' ? 'The formula ends too early.' : `\`${found}\` isn't expected here.`;
			return { formula: undefined, errors: [{ code: 'syntax', message, from, to }] };
		}
	} while (cursor.next());

	const slice = (node: SyntaxNode) => text.slice(node.from, node.to);
	const unitOf = (node: SyntaxNode) => {
		const unit = node.getChild('Unit');
		return unit === null ? {} : { unit: slice(unit).slice(1, -1).trim() };
	};
	const expressions = (node: SyntaxNode) => node.getChildren('Expression');
	const operatorOf = (left: SyntaxNode, right: SyntaxNode): BinaryOperator => {
		const operator = text.slice(left.to, right.from).trim();
		return (words[operator] ?? operator) as BinaryOperator;
	};
	// Parentheses aren't nodes of their own, so a comparison inside them isn't a direct child
	const comparesValues = (node: SyntaxNode): boolean => {
		if (node.name === 'InExpression') {
			return true;
		}
		const [left, right] = expressions(node);
		return node.name === 'BinaryExpression' && isComparison(operatorOf(left!, right!));
	};

	const convert = (node: SyntaxNode): Expression => {
		const span = { from: node.from, to: node.to };
		switch (node.name) {
			case 'NumberLiteral':
				return { type: 'number', value: Number(slice(node.getChild('Number')!)), ...unitOf(node), ...span };
			case 'BooleanLiteral':
				return { type: 'boolean', value: slice(node) === 'true', ...span };
			case 'StringLiteral':
				return { type: 'string', value: slice(node).slice(1, -1).replaceAll(/\\(.)/gu, '$1'), ...span };
			case 'EntryReference': {
				const dotted = node.getChild('Path');
				const path =
					dotted === null
						? slice(node.getChild('Entry')!).slice(1, -1).replaceAll(/\\(.)/gu, '$1')
						: slice(dotted).replaceAll('.', '/');
				return { type: 'entry', path: normalizePath(path), ...unitOf(node), ...span };
			}
			case 'Variable':
				return { type: 'name', name: slice(node), ...span };
			case 'Call':
				return {
					type: 'call',
					name: slice(node.getChild('Identifier')!),
					arguments: expressions(node.getChild('ArgList')!).map(convert),
					...span,
				};
			case 'ParenthesizedExpression':
				return convert(expressions(node)[0]!);
			case 'UnaryExpression':
				return { type: 'negate', operand: convert(expressions(node)[0]!), ...span };
			case 'NotExpression':
				return { type: 'not', operand: convert(expressions(node)[0]!), ...span };
			case 'BinaryExpression': {
				const [left, right] = expressions(node) as [SyntaxNode, SyntaxNode];
				const operator = operatorOf(left, right);
				if (isComparison(operator) && [left, right].some((side) => comparesValues(side))) {
					throw new ParseError(chainMessage, span);
				}
				return { type: 'binary', operator, left: convert(left), right: convert(right), ...span };
			}
			case 'InExpression': {
				const [value] = expressions(node) as [SyntaxNode];
				if (comparesValues(value)) {
					throw new ParseError(chainMessage, span);
				}
				return { type: 'in', value: convert(value), list: expressions(node.getChild('List')!).map(convert), ...span };
			}
			case 'ConditionalExpression': {
				const [condition, ifTrue, ifFalse] = expressions(node).map(convert) as [Expression, Expression, Expression];
				return { type: 'conditional', condition, ifTrue, ifFalse, ...span };
			}
			default:
				throw new Error(`Unexpected ${node.name} node`);
		}
	};

	const top = tree.topNode;
	try {
		const definitions = top.getChildren('Definition').map((node): Definition => {
			return {
				name: slice(node.getChild('Identifier')!),
				value: convert(expressions(node)[0]!),
				from: node.from,
				to: node.to,
			};
		});
		return { formula: { definitions, result: convert(expressions(top).at(-1)!) }, errors: [] };
	} catch (error) {
		if (error instanceof ParseError) {
			return { formula: undefined, errors: [{ code: 'syntax', message: error.message, ...error.span }] };
		}
		throw error;
	}
}

/** Paths written with dots, ex. `/Arm/Position` as `Arm.Position`, see the `Path` token in `formula.grammar` */
const dottedPath = /^\/[a-z_]\w*(?:\/\w+)+$/iu;

const precedence = {
	conditional: 0,
	'||': 1,
	'&&': 2,
	not: 3,
	'<': 4,
	'<=': 4,
	'>': 4,
	'>=': 4,
	'==': 4,
	'!=': 4,
	in: 4,
	'+': 5,
	'-': 5,
	'*': 6,
	'/': 6,
	'%': 6,
	negate: 7,
	'^': 8,
} as const;
const atom = 9;

function precedenceOf(expression: Expression): number {
	switch (expression.type) {
		case 'binary':
			return precedence[expression.operator];
		case 'negate':
		case 'not':
		case 'in':
		case 'conditional':
			return precedence[expression.type];
		default:
			return atom;
	}
}

/** A formula's text, canonical when the formula has no definitions, see `docs/language.md` */
export function format(formula: Formula): string {
	return [
		...formula.definitions.map(({ name, value }) => `${name} = ${formatExpression(value)}`),
		formatExpression(formula.result),
	].join('\n');
}

function formatUnit(unit: string | undefined): string {
	return unit === undefined ? '' : `[${parseUnit(unit)?.label ?? unit}]`;
}

function formatExpression(expression: Expression): string {
	const wrap = (inner: Expression, parentheses: boolean) =>
		parentheses ? `(${formatExpression(inner)})` : formatExpression(inner);
	switch (expression.type) {
		case 'number':
			return `${String(expression.value)}${formatUnit(expression.unit)}`;
		case 'boolean':
			return String(expression.value);
		case 'string':
			return `"${expression.value.replaceAll(/["\\]/gu, '\\$&')}"`;
		case 'entry': {
			const path = dottedPath.test(expression.path)
				? expression.path.slice(1).replaceAll('/', '.')
				: `\`${expression.path.replaceAll(/[`\\]/gu, '\\$&')}\``;
			return `${path}${formatUnit(expression.unit)}`;
		}
		case 'name':
			return expression.name;
		case 'call':
			return `${expression.name}(${expression.arguments.map(formatExpression).join(', ')})`;
		case 'negate':
			return `-${wrap(expression.operand, precedenceOf(expression.operand) < precedence.negate)}`;
		case 'not': {
			// Parentheses make what's negated clear, ex. `!(a < b)`, though only `&&` and `||` need them
			const operand = precedenceOf(expression.operand);
			return `!${wrap(expression.operand, operand < precedence.negate && operand !== precedence.not)}`;
		}
		case 'binary': {
			const own = precedence[expression.operator];
			const left = precedenceOf(expression.left);
			const right = precedenceOf(expression.right);
			// `^` groups from the right, comparisons don't chain, and the others group from the left
			const power = expression.operator === '^';
			const leftParentheses = power || isComparison(expression.operator) ? left <= own : left < own;
			const rightParentheses = power ? right < precedence.negate : right <= own;
			return `${wrap(expression.left, leftParentheses)} ${expression.operator} ${wrap(expression.right, rightParentheses)}`;
		}
		case 'in': {
			// Comparisons don't chain, so one on the left needs parentheses
			const value = wrap(expression.value, precedenceOf(expression.value) <= precedence.in);
			return `${value} in [${expression.list.map(formatExpression).join(', ')}]`;
		}
		case 'conditional': {
			// Conditionals group from the right, so only one in the condition needs parentheses
			const condition = wrap(expression.condition, precedenceOf(expression.condition) === precedence.conditional);
			return `${condition} ? ${formatExpression(expression.ifTrue)} : ${formatExpression(expression.ifFalse)}`;
		}
	}
}
