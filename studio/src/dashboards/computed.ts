import type { LoroDoc } from 'loro-crdt';
import { useSyncExternalStore } from 'react';
import { type ComputedDefinition, readComputed, writeComputed } from '@doglog/dashboards/dashboards/computed-doc';
import { getDoc, subscribeDashboards } from '@/dashboards/dashboards';

// Read again once the document changes, by its version since listeners of the dashboards can read it before this
// module would hear about the change
const cache = new WeakMap<LoroDoc, { version: string; computed: ReadonlyMap<string, ComputedDefinition> }>();

/** A dashboard's computed entries by name, the same map until the dashboard changes */
export function getComputedEntries(id: string): ReadonlyMap<string, ComputedDefinition> {
	const { doc } = getDoc(id);
	const version = JSON.stringify(doc.frontiers());
	let cached = cache.get(doc);
	if (cached?.version !== version) {
		cached = { version, computed: readComputed(doc) };
		cache.set(doc, cached);
	}
	return cached.computed;
}

export function useComputedEntries(id: string): ReadonlyMap<string, ComputedDefinition> {
	return useSyncExternalStore(subscribeDashboards, () => getComputedEntries(id));
}

/**
 * Add, replace, or delete (with `undefined`) one of a dashboard's computed entries, as an undo step. `replaces` is the
 * name it's renamed from.
 */
export function setComputedEntry(
	id: string,
	name: string,
	definition: ComputedDefinition | undefined,
	replaces?: string,
): void {
	const { doc } = getDoc(id);
	if (replaces !== undefined && replaces !== name) {
		writeComputed(doc, replaces, undefined);
	}
	writeComputed(doc, name, definition);
	doc.commit();
}
