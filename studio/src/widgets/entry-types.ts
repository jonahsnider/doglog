import { entryKinds, type EntryInfo } from '@doglog/dashboards/data/entry-kind';
import type { Binding, BindingSource } from '@doglog/dashboards/widgets/bindings';
import type { WidgetBinding } from '@doglog/dashboards/widgets/widget-definition';
import * as z from 'zod';
import { readStorage, writeStorage } from '@/lib/persisted-store';

const entryTypesKey = 'bound-entry-types';
const saved = z.array(z.tuple([z.string(), z.object({ type: z.string(), kind: z.enum(entryKinds) })]));
const types = new Map(saved.safeParse(readStorage(entryTypesKey, true)).data);
const key = ({ name, pin }: Pick<Binding, 'name' | 'pin'>) => JSON.stringify([name, pin]);

export function lastEntryType(binding: Binding): EntryInfo | undefined {
	const info = types.get(key(binding));
	return info && { ...info, name: binding.name, metadata: {} };
}

// A source can change an entry to a type this widget no longer accepts.
function observedEntry(binding: WidgetBinding, sources: readonly BindingSource[]) {
	if (binding.entry) {
		return binding.entry;
	}
	for (const source of sources) {
		if (binding.pin !== undefined && binding.pin !== source.name) {
			continue;
		}
		const entry = source.entryNamed(binding.name);
		if (entry) {
			return entry;
		}
	}
	return undefined;
}

export function rememberEntryTypes(bindings: readonly WidgetBinding[], sources: readonly BindingSource[]) {
	if (sources.length === 0) {
		return;
	}
	let changed = false;
	for (const binding of bindings) {
		const entry = observedEntry(binding, sources);
		if (!entry) {
			continue;
		}
		const id = key(binding);
		const { type, kind } = entry;
		const previous = types.get(id);
		if (previous?.type === type && previous.kind === kind) {
			continue;
		}
		types.delete(id);
		types.set(id, { type, kind });
		changed = true;
	}
	if (changed) {
		// Discard old names as dashboards and logs change.
		while (types.size > 1000) {
			types.delete(types.keys().next().value!);
		}
		writeStorage(entryTypesKey, [...types], true);
	}
}
