import { entryKinds, type EntryInfo } from '@doglog/dashboards/data/entry-kind';
import type { Binding, BindingSource } from '@doglog/dashboards/widgets/bindings';
import type { WidgetBinding } from '@doglog/dashboards/widgets/widget-definition';
import * as z from 'zod';
import { createAtom } from '@tanstack/store';
import { useSelector } from '@tanstack/react-store';
import { onStorageChange, readStorage, writeStorage } from '@/lib/persisted-store';

const entryTypesKey = 'bound-entry-types';
const saved = z.array(z.tuple([z.string(), z.object({ type: z.string(), kind: z.enum(entryKinds) })]));
const limit = 1000;
const readTypes = () => saved.safeParse(readStorage(entryTypesKey, true)).data;
const types = createAtom(new Map(readTypes()));
let unsaved = false;

function save(updated: ReturnType<typeof types.get>) {
	while (updated.size > limit) {
		updated.delete(updated.keys().next().value!);
	}
	unsaved = !writeStorage(entryTypesKey, [...updated], true);
	types.set(updated);
}

onStorageChange(entryTypesKey, () => {
	const stored = readTypes();
	if (!stored) {
		return;
	}
	const latest = new Map(stored);
	// Overlapping writes can each miss the other tab's additions. Restore missing names
	// only if there's room, so tabs never bring back evicted entries.
	const missing = [...types.get()].filter(([id]) => !latest.has(id));
	if (missing.length > 0 && latest.size < limit) {
		save(new Map([...missing, ...stored]));
	} else {
		unsaved = false;
		types.set(latest);
	}
});

const key = ({ name, pin }: Pick<Binding, 'name' | 'pin'>) => JSON.stringify([name, pin]);

export function lastEntryType(binding: Binding, snapshot = types.get()): EntryInfo | undefined {
	const info = snapshot.get(key(binding));
	return info && { ...info, name: binding.name, metadata: {} };
}

export function useLastEntryType(offline: boolean) {
	const snapshot = useSelector(types, (value) => (offline ? value : undefined));
	return snapshot && ((binding: Binding) => lastEntryType(binding, snapshot));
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
	const current = types.get();
	let updated: typeof current | undefined;
	for (const binding of bindings) {
		const entry = observedEntry(binding, sources);
		if (!entry) {
			continue;
		}
		const id = key(binding);
		const { type, kind } = entry;
		const previous = (updated ?? current).get(id);
		if (previous?.type === type && previous.kind === kind) {
			continue;
		}
		// Another tab may have saved entries before its storage event reaches us.
		if (!updated) {
			const stored = readTypes();
			updated = unsaved ? new Map([...(stored ?? []), ...current]) : new Map(stored ?? current);
		}
		updated.delete(id);
		updated.set(id, { type, kind });
	}
	if (updated) {
		save(updated);
	}
}
