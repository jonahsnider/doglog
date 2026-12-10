import type { LoroDoc } from 'loro-crdt';
import { LoroMap } from 'loro-crdt';
import { setEntries } from '../lib/loro.ts';

/** An entry calculated from a formula, defined in a dashboard */
export type ComputedDefinition = {
	readonly formula: string;
	/** The output unit, the formula's own unit when unset */
	readonly unit?: string | undefined;
};

/** A dashboard's computed entries by name, each a map so peers editing different entries both keep their edits */
function getComputed(doc: LoroDoc): LoroMap {
	return doc.getMap('computed');
}

export function readComputed(doc: LoroDoc): Map<string, ComputedDefinition> {
	const computed = new Map<string, ComputedDefinition>();
	for (const [name, value] of getComputed(doc).entries()) {
		const data: unknown = value instanceof LoroMap ? value.toJSON() : undefined;
		if (typeof data === 'object' && data !== null && 'formula' in data && typeof data.formula === 'string') {
			const unit = 'unit' in data ? data.unit : undefined;
			computed.set(name, { formula: data.formula, unit: typeof unit === 'string' ? unit : undefined });
		}
	}
	return computed;
}

/** Add or replace a computed entry, or delete it when `definition` is `undefined`. Doesn't commit. */
export function writeComputed(doc: LoroDoc, name: string, definition: ComputedDefinition | undefined): void {
	const computed = getComputed(doc);
	if (definition === undefined) {
		if (computed.get(name) !== undefined) {
			computed.delete(name);
		}
		return;
	}
	setEntries(computed.ensureMergeableMap(name), { formula: definition.formula, unit: definition.unit });
}

export function copyComputed(from: LoroDoc, to: LoroDoc): void {
	const computed = readComputed(from);
	if (computed.size === 0) {
		return;
	}
	for (const [name, definition] of computed) {
		writeComputed(to, name, definition);
	}
	to.commit();
}
