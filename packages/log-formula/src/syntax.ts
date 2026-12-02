import type { SyntaxNode } from '@lezer/common';
import { parser } from './parser.ts';
import { parseUnit } from './units.ts';

/** Where something is in a formula's text, in UTF-16 code units */
export type Span = { readonly from: number; readonly to: number };

/** A number, ex. `2` or `2[in]` */
export type NumberLiteral = Span & { readonly type: 'number'; readonly value: number; readonly unit?: string };

/** An entry by its path, which always starts with `/`, with an optional unit */
export type EntryReference = Span & { readonly type: 'entry'; readonly path: string; readonly unit?: string };

/** A name defined on an earlier line */
export type NameReference = Span & { readonly type: 'name'; readonly name: string };

export type Call = Span & { readonly type: 'call'; readonly name: string; readonly arguments: readonly Expression[] };

export type Negation = Span & { readonly type: 'negate'; readonly operand: Expression };

export type BinaryOperator = '+' | '-' | '*' | '/' | '^';

export type BinaryOperation = Span & {
	readonly type: 'binary';
	readonly operator: BinaryOperator;
	readonly left: Expression;
	readonly right: Expression;
};

export type Expression = NumberLiteral | EntryReference | NameReference | Call | Negation | BinaryOperation;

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
		| 'undefined-name'
		| 'duplicate-name'
		| 'no-entries';
	readonly message: string;
};

export type ParseResult =
	| { readonly formula: Formula; readonly errors: readonly [] }
	| { readonly formula: undefined; readonly errors: readonly FormulaError[] };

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

	const convert = (node: SyntaxNode): Expression => {
		const span = { from: node.from, to: node.to };
		switch (node.name) {
			case 'NumberLiteral':
				return { type: 'number', value: Number(slice(node.getChild('Number')!)), ...unitOf(node), ...span };
			case 'EntryReference': {
				const path = slice(node.getChild('Entry')!).slice(1, -1).replaceAll(/\\(.)/gu, '$1');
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
			case 'BinaryExpression': {
				const [left, right] = expressions(node) as [SyntaxNode, SyntaxNode];
				const operator = text.slice(left.to, right.from).trim() as BinaryOperator;
				return { type: 'binary', operator, left: convert(left), right: convert(right), ...span };
			}
			default:
				throw new Error(`Unexpected ${node.name} node`);
		}
	};

	const top = tree.topNode;
	const definitions = top.getChildren('Definition').map((node): Definition => {
		return {
			name: slice(node.getChild('Identifier')!),
			value: convert(expressions(node)[0]!),
			from: node.from,
			to: node.to,
		};
	});
	return { formula: { definitions, result: convert(expressions(top).at(-1)!) }, errors: [] };
}

const precedence = { '+': 1, '-': 1, '*': 2, '/': 2, negate: 3, '^': 4 } as const;

function precedenceOf(expression: Expression): number {
	if (expression.type === 'binary') {
		return precedence[expression.operator];
	}
	return expression.type === 'negate' ? precedence.negate : 5;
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
		case 'entry':
			return `\`${expression.path.replaceAll(/[`\\]/gu, '\\$&')}\`${formatUnit(expression.unit)}`;
		case 'name':
			return expression.name;
		case 'call':
			return `${expression.name}(${expression.arguments.map(formatExpression).join(', ')})`;
		case 'negate':
			return `-${wrap(expression.operand, precedenceOf(expression.operand) < precedence.negate)}`;
		case 'binary': {
			const own = precedence[expression.operator];
			const left = precedenceOf(expression.left);
			const right = precedenceOf(expression.right);
			// `^` groups from the right, the others from the left
			const power = expression.operator === '^';
			const leftParentheses = power ? left <= own : left < own;
			const rightParentheses = power ? right < precedence.negate : right <= own;
			return `${wrap(expression.left, leftParentheses)} ${expression.operator} ${wrap(expression.right, rightParentheses)}`;
		}
	}
}
