import { syntaxTree } from '@codemirror/language';
// react-doctor-disable-next-line react-doctor/prefer-dynamic-import -- Only loaded with the lazy formula editor
import { showTooltip } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { builtInFunctions, type FormulaFunction, type Unit } from '@team581/log-formula';
import { ComputedEntry } from '@/data/computed-entry';
import type { Entry } from '@/data/data-store';
import { formatValue } from '@/data/format-value';
import { inferUnit } from '@doglog/dashboards/data/units';
import { unitHelp } from '@/computed/unit-help';

export const functionsByName = new Map(builtInFunctions.map((fn) => [fn.name, fn]));

/** A details card like an editor's hover: a title in code, labeled fields, and a description */
export function details({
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

export function entryDetails(entry: Entry, time: number | undefined): HTMLElement {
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
function typedSignature(fn: FormulaFunction, active?: number): HTMLElement {
	const code = document.createElement('code');
	code.className = 'cm-formula-details-title';
	const add = (text: string, token?: 'function' | 'parameter' | 'type' | 'active') => {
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
		add(
			rest ? '...rest' : parameter,
			active !== undefined && (active === index || (rest && active > index)) ? 'active' : 'parameter',
		);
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

export function functionDetails(fn: FormulaFunction): HTMLElement {
	return details({ title: typedSignature(fn), text: fn.description });
}

export function unitDetails(unit: Unit) {
	const { kind, name, conversion } = unitHelp(unit);
	return details({
		title: unit.label || '1',
		fields: [
			['Measure', kind],
			['Name', name],
			['Base units', conversion],
		],
	});
}

export const signatureHelp = showTooltip.compute(['doc', 'selection'], (state) => {
	const { head, empty } = state.selection.main;
	if (!empty) {
		return null;
	}
	for (let node: SyntaxNode | null = syntaxTree(state).resolveInner(head, -1); node; node = node.parent) {
		if (node.name !== 'ArgList' || node.getChild(')')?.to === head) {
			continue;
		}
		const id = node.parent?.getChild('Identifier');
		const fn = id && functionsByName.get(state.sliceDoc(id.from, id.to));
		if (!fn) {
			return null;
		}
		const index = node.getChildren(',').filter((comma) => comma.to <= head).length;
		return {
			pos: node.from,
			above: true,
			create: () => {
				const dom = document.createElement('div');
				dom.className = 'cm-formula-signature';
				dom.append(typedSignature(fn, index));
				return { dom };
			},
		};
	}
	return null;
});
