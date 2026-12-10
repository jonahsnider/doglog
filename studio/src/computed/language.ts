import { autocompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { defineLanguageFacet, HighlightStyle, Language, syntaxHighlighting, syntaxTree } from '@codemirror/language';
import { type Diagnostic, linter } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import { Decoration, EditorView, hoverTooltip } from '@codemirror/view';
import { type Input, Parser, type PartialParse, type TreeFragment } from '@lezer/common';
import { styleTags, tags } from '@lezer/highlight';
import { builtInFunctions, type FormulaFunction, normalizePath, parser } from '@team581/log-formula';
import type { ComputedProblem } from '@/computed/check';
import { checkTarget, formulaPath, splitTarget } from '@/computed/target';
import { ComputedEntry, findInput, formulaInputType } from '@/data/computed-entry';
import type { Entry } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { inferUnit } from '@doglog/dashboards/data/units';

const formulaParser = parser.configure({
	props: [
		styleTags({
			Number: tags.number,
			String: tags.special(tags.string),
			Unit: tags.unit,
			'Entry Path': tags.string,
			'Call/Identifier': tags.function(tags.variableName),
			'Definition/Identifier': tags.definition(tags.variableName),
			Variable: tags.variableName,
			'true false': tags.bool,
			'not and or in': tags.operatorKeyword,
			'CompareOp "+" "-" "*" "/" "%" "^" "!" "&&" "||" "=" "?" ":"': tags.operator,
			'( )': tags.paren,
			'[ ]': tags.squareBracket,
		}),
	],
});

/**
 * Parses the editor's text with its target blanked out, since the language doesn't have it, see `splitTarget()`. The
 * text keeps its length, so nodes are where they are in the editor.
 */
class TargetParser extends Parser {
	createParse(
		input: Input,
		_fragments: readonly TreeFragment[],
		ranges: readonly { from: number; to: number }[],
	): PartialParse {
		const text = splitTarget(input.read(0, input.length)).formula;
		// Formulas are short, so they're parsed again whole instead of reusing earlier trees
		return formulaParser.createParse(
			{
				length: text.length,
				lineChunks: false,
				chunk: (from) => text.slice(from),
				read: (from, to) => text.slice(from, to),
			},
			[],
			ranges,
		);
	}
}

const language = new Language(defineLanguageFacet(), new TargetParser(), [], 'formula');

// The target isn't in the syntax tree, so it's highlighted on its own
const targetHighlight = EditorView.decorations.compute(['doc'], (state) => {
	const { name, nameSpan, unitSpan } = splitTarget(state.doc.toString());
	if (name === undefined) {
		return Decoration.none;
	}
	const marks = [Decoration.mark({ class: 'cm-formula-target' }).range(nameSpan.from, nameSpan.to)];
	if (unitSpan !== undefined) {
		marks.push(Decoration.mark({ class: 'cm-formula-target-unit' }).range(unitSpan.from, unitSpan.to));
	}
	return Decoration.set(marks);
});

// Colors from the theme, so they follow light and dark mode
const highlightStyle = HighlightStyle.define([
	{ tag: [tags.number, tags.bool, tags.special(tags.string)], color: 'var(--color-text-accent)' },
	{ tag: tags.unit, color: 'var(--color-text-secondary)' },
	{ tag: tags.string, color: 'var(--color-text-success)' },
	{ tag: tags.function(tags.variableName), color: 'var(--color-text-warning)' },
	{ tag: [tags.operator, tags.operatorKeyword], color: 'var(--color-text-secondary)' },
]);

/** What the editor checks a formula against */
export type FormulaContext = {
	/** The entries of the source shown first */
	readonly entries: () => ReadonlyMap<string, Entry>;
	/** The cursor time (µs), for showing entries' current values */
	readonly time: () => number | undefined;
};

/** A details card like an editor's hover: a title in code, labeled fields, and a description */
function details({
	title,
	fields = [],
	text,
}: {
	title: string | HTMLElement;
	fields?: readonly (readonly [string, string | undefined])[];
	text?: string | undefined;
}): HTMLElement {
	const dom = document.createElement('div');
	dom.className = 'cm-formula-details';
	if (typeof title === 'string') {
		const heading = document.createElement('code');
		heading.className = 'cm-formula-details-title';
		heading.textContent = title;
		dom.append(heading);
	} else {
		dom.append(title);
	}
	const shown = fields.filter(([, value]) => value !== undefined && value !== '');
	if (shown.length > 0) {
		const list = document.createElement('dl');
		for (const [label, value] of shown) {
			const term = document.createElement('dt');
			term.textContent = label;
			const description = document.createElement('dd');
			description.textContent = value!;
			list.append(term, description);
		}
		dom.append(list);
	}
	if (text !== undefined && text !== '') {
		const paragraph = document.createElement('p');
		paragraph.textContent = text;
		dom.append(paragraph);
	}
	return dom;
}

function entryDetails(entry: Entry, time: number | undefined): HTMLElement {
	const value = time === undefined ? undefined : entry.samples.valueAt(time);
	return details({
		title: entry.name,
		fields: [
			['Type', entry.type === entry.kind ? entry.kind : `${entry.kind} (${entry.type})`],
			['Unit', inferUnit(entry)?.label],
			['At cursor', value === undefined ? undefined : formatValue(value)],
			['Formula', entry instanceof ComputedEntry ? entry.formula : undefined],
		],
	});
}

/** A function's signature with types, ex. `clamp(x: number, low: number, high: number): number`, highlighted */
function typedSignature(fn: FormulaFunction): HTMLElement {
	const code = document.createElement('code');
	code.className = 'cm-formula-details-title';
	const add = (text: string, token?: 'function' | 'parameter' | 'type') => {
		const span = document.createElement('span');
		if (token !== undefined) {
			span.className = `cm-formula-${token}`;
		}
		span.textContent = text;
		code.append(span);
	};
	// Arguments are numbers, text for text functions, or also booleans when the function says so, see `FormulaFunction`
	const parameters = (/\((?<list>.*)\)/u.exec(fn.signature ?? '')?.groups?.['list'] ?? '')
		.split(',')
		.map((parameter) => parameter.trim())
		.filter((parameter) => parameter !== '');
	const booleans = new Set(fn.booleans);
	const conditions = new Set(fn.conditions);
	add(fn.name, 'function');
	add('(');
	for (const [index, parameter] of parameters.entries()) {
		if (index > 0) {
			add(', ');
		}
		const rest = parameter === '…';
		add(rest ? '...rest' : parameter, 'parameter');
		add(': ');
		let type = 'number';
		if ('applyText' in fn) {
			type = 'string';
		} else if (rest) {
			type = 'number[]';
		} else if (conditions.has(index)) {
			type = 'boolean';
		} else if (booleans.has(index)) {
			type = 'number | boolean';
		}
		add(type, 'type');
	}
	add('): ');
	add('struct' in fn ? fn.struct.name : (fn.result ?? 'number'), 'type');
	return code;
}

function functionDetails(fn: FormulaFunction): HTMLElement {
	return details({ title: typedSignature(fn), text: fn.description });
}

function completions(context: FormulaContext) {
	return (completion: CompletionContext) => {
		// Ctrl+Space lists everything even without a word before the cursor
		const from = completion.matchBefore(/`[^`\n]*|[\w.]+/u)?.from ?? (completion.explicit ? completion.pos : undefined);
		if (from === undefined || (from === completion.pos && !completion.explicit)) {
			return null;
		}
		const entries = [...context.entries().values()].filter((entry) => formulaInputType(entry) !== undefined);
		const options: Completion[] = [
			...builtInFunctions.map((fn) => ({
				label: fn.name,
				type: 'function',
				detail: fn.signature,
				info: () => functionDetails(fn),
				apply: `${fn.name}(`,
			})),
			...entries.map((entry) => ({
				label: formulaPath(entry.name),
				type: 'variable',
				detail: entry.kind,
				info: () => entryDetails(entry, context.time()),
			})),
		];
		return { from, options };
	};
}

function hover(context: FormulaContext) {
	return hoverTooltip((view, position) => {
		const node = syntaxTree(view.state).resolveInner(position, 1);
		const reference = node.name === 'Entry' || node.name === 'Path' ? node : undefined;
		const call = node.name === 'Identifier' && node.parent?.name === 'Call' ? node : undefined;
		const target = reference ?? call;
		if (target === undefined) {
			return null;
		}
		const text = view.state.sliceDoc(target.from, target.to);
		let create: () => HTMLElement;
		if (call) {
			const fn = builtInFunctions.find((other) => other.name === text);
			if (fn === undefined) {
				return null;
			}
			create = () => functionDetails(fn);
		} else {
			const path = normalizePath(
				reference!.name === 'Entry' ? text.slice(1, -1).replaceAll(/\\(.)/gu, '$1') : text.replaceAll('.', '/'),
			);
			const entry = findInput(context.entries(), splitTarget(view.state.doc.toString()).name ?? '/', path);
			create = () =>
				entry === undefined
					? details({ title: path, text: "Isn't in this source." })
					: entryDetails(entry, context.time());
		}
		return {
			pos: target.from,
			end: target.to,
			above: true,
			create: () => ({ dom: create() }),
		};
	});
}

const diagnostic =
	(severity: Diagnostic['severity']) =>
	({ from, to, message }: ComputedProblem): Diagnostic => ({ from, to, severity, message });

function lint(context: FormulaContext) {
	return linter(
		(view) => {
			const formula = view.state.doc.toString();
			if (formula.trim() === '') {
				return [];
			}
			const { result } = checkTarget(context.entries(), formula);
			return [...result.errors.map(diagnostic('error')), ...result.warnings.map(diagnostic('warning'))];
		},
		{ delay: 150 },
	);
}

/** Highlighting, completion, hover details, and errors for formulas */
export function formulaLanguage(context: FormulaContext): Extension {
	return [
		language,
		syntaxHighlighting(highlightStyle),
		targetHighlight,
		autocompletion({ override: [completions(context)], icons: false }),
		hover(context),
		lint(context),
	];
}
