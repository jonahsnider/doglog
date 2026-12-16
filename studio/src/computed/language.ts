import {
	details,
	entryDetails,
	functionsByName,
	functionDetails,
	unitDetails,
	signatureHelp,
} from '@/computed/details';
import { autocompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { syntaxTree } from '@codemirror/language';
import { type Diagnostic, linter } from '@codemirror/lint';
import type { EditorState, Extension } from '@codemirror/state';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import { hoverTooltip } from '@codemirror/view';
import { highlighting, language } from '@/computed/highlighting';
import { builtInFunctions, normalizePath, parseUnit, sameDimension, type Unit } from '@team581/log-formula';
import type { DataSet } from '@/data/data-set';
import { draftEntry, valueAt } from '@/computed/preview';
import { suggestedUnits } from '@/computed/unit-help';
import { checkComputed, type ComputedProblem } from '@/computed/check';
import { checkTarget, formulaPath, splitTarget } from '@/computed/target';
import { findInput, formulaInputType } from '@/data/computed-entry';
import type { Entry } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { inferUnit } from '@doglog/dashboards/data/units';

/** What the editor checks a formula against */
export type FormulaContext = {
	readonly data: () => DataSet | undefined;
	/** The entries of the source shown first */
	readonly entries: () => ReadonlyMap<string, Entry>;
	/** The cursor time (µs), for showing entries' current values */
	readonly time: () => number | undefined;
};

function unitCompletions(completion: CompletionContext, context: FormulaContext) {
	const { state, pos } = completion;
	const match = completion.matchBefore(/\[[^[\]\n]*/u);
	if (!match) {
		return null;
	}
	const target = splitTarget(state.doc.toString());
	const output = target.unitSpan?.from === match.from;
	const node = syntaxTree(state).resolveInner(match.from, -1);
	if (
		!output &&
		!['Path', 'Entry', 'Number'].includes(node.name) &&
		syntaxTree(state).resolveInner(match.from, 1).name !== 'Unit'
	) {
		return null;
	}
	const prefix = match.text.slice(1);
	const part = prefix.split(/[*/·]/u).at(-1)!.trimStart();
	const compound = part !== prefix.trimStart();
	let expected: Unit | undefined;
	if (output && target.name !== undefined) {
		const result = checkComputed(context.entries(), { name: target.name, formula: target.formula });
		if (result.unit !== undefined) {
			expected = parseUnit(result.unit);
		}
	} else if (node.name === 'Entry' || node.name === 'Path') {
		const entry = resolveEntry(state, context, node);
		if (entry) {
			expected = inferUnit(entry);
		}
	}
	const alias = parseUnit(part)?.label;
	const options: Completion[] = suggestedUnits
		.filter(({ unit }) => !compound || unit.factors.length === 1)
		.map(({ unit, kind, name }) => ({
			label: `${unit.label} ${name} ${kind}${alias === unit.label ? ` ${part}` : ''}`,
			displayLabel: unit.label,
			apply: unit.label,
			detail: name,
			info: () => unitDetails(unit),
			boost: expected && sameDimension(expected, unit) ? (expected.label === unit.label ? 60 : 50) : 0,
		}));
	const suffix = /^[^*/·^\]\s]*/u.exec(state.sliceDoc(pos, state.doc.lineAt(pos).to))![0];
	return { from: pos - part.length, to: pos + suffix.length, options };
}

function resolveEntry(state: EditorState, context: FormulaContext, node: { name: string; from: number; to: number }) {
	const text = state.sliceDoc(node.from, node.to);
	const path = normalizePath(
		node.name === 'Entry' ? text.slice(1, -1).replaceAll(/\\(.)/gu, '$1') : text.replaceAll('.', '/'),
	);
	return findInput(context.entries(), splitTarget(state.doc.toString()).name ?? '/', path);
}

// Read complete definitions from the syntax tree even while the last line is unfinished.
function locals(state: EditorState, context: FormulaContext, before: number) {
	const data = context.data();
	const target = splitTarget(state.doc.toString()).name ?? '/';
	return syntaxTree(state)
		.topNode.getChildren('Definition')
		.flatMap((def) => {
			const id = def.getChild('Identifier');
			const equals = def.getChild('=');
			if (!id || !equals || def.to >= before) {
				return [];
			}
			const name = state.sliceDoc(id.from, id.to);
			const formula = `${state.sliceDoc(0, def.to)}\n${name}`;
			const result = checkComputed(context.entries(), { name: target, formula });
			const info = () => {
				const time = context.time();
				const value =
					data && time !== undefined ? valueAt(draftEntry(data, target, formula, undefined), time) : undefined;
				return details({
					title: name,
					fields: [
						['Type', result.type],
						['Unit', result.unit],
						['At cursor', value === undefined ? undefined : formatValue(value)],
						['Formula', state.sliceDoc(equals.to, def.to).trim()],
					],
				});
			};
			return [{ label: name, detail: result.unit ?? result.type ?? 'variable', boost: 20, info }];
		});
}

function completions(context: FormulaContext) {
	return (completion: CompletionContext) => {
		const units = unitCompletions(completion, context);
		if (units) {
			return units;
		}
		// Ctrl+Space lists everything even without a word before the cursor
		const from = completion.matchBefore(/`[^`\n]*|[\w.]+/u)?.from ?? (completion.explicit ? completion.pos : undefined);
		if (from === undefined || (from === completion.pos && !completion.explicit)) {
			return null;
		}
		const entries = [...context.entries().values()].filter((entry) => formulaInputType(entry) !== undefined);
		const options: Completion[] = [
			...locals(completion.state, context, completion.pos),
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
	return hoverTooltip((view, position, side) => {
		const { state } = view;
		const node = syntaxTree(state).resolveInner(position, side);
		const targetUnit = splitTarget(state.doc.toString()).unitSpan;
		const span =
			node.name === 'Unit'
				? node
				: targetUnit && position >= targetUnit.from && position <= targetUnit.to
					? targetUnit
					: undefined;
		if (span) {
			const unit = parseUnit(state.sliceDoc(span.from + 1, span.to - 1));
			return unit ? { pos: span.from, end: span.to, above: true, create: () => ({ dom: unitDetails(unit) }) } : null;
		}
		// A unit hint is a widget at the right edge of its entry.
		if (side === 1 && position > 0) {
			const left = syntaxTree(state).resolveInner(position, -1);
			if (left.to === position && (left.name === 'Entry' || left.name === 'Path')) {
				const entry = resolveEntry(state, context, left);
				const unit = entry && inferUnit(entry);
				if (unit) {
					return { pos: position, above: true, create: () => ({ dom: unitDetails(unit) }) };
				}
			}
		}
		if (node.name === 'Identifier' && (node.parent?.name === 'Variable' || node.parent?.name === 'Definition')) {
			const local = locals(state, context, node.parent.name === 'Definition' ? node.parent.to + 1 : position).find(
				(item) => item.label === state.sliceDoc(node.from, node.to),
			);
			return local ? { pos: node.from, end: node.to, above: true, create: () => ({ dom: local.info() }) } : null;
		}
		const reference = node.name === 'Entry' || node.name === 'Path' ? node : undefined;
		const call = node.name === 'Identifier' && node.parent?.name === 'Call' ? node : undefined;
		const target = reference ?? call;
		if (target === undefined) {
			return null;
		}
		const text = view.state.sliceDoc(target.from, target.to);
		let create: () => HTMLElement;
		if (call) {
			const fn = functionsByName.get(text);
			if (fn === undefined) {
				return null;
			}
			create = () => functionDetails(fn);
		} else {
			const entry = resolveEntry(state, context, target);
			create = () =>
				entry === undefined
					? details({ title: text, text: "Isn't in this source." })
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
		highlighting,
		language.data.of({ autocomplete: completions(context) }),
		autocompletion({ icons: false }),
		signatureHelp,
		hover(context),
		lint(context),
	];
}
