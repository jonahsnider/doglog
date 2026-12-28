import { useMemo } from 'react';
import { useDataVersion, useEntries } from '@/data/data-store';
import { type Mechanism, type MechanismLayout, mechanismLayout, readMechanism } from '@/data/mechanism';
import { useCursorTime } from '@/timeline/timeline';
import type { WidgetBinding } from '@/widgets/widget-type';

// Samples change in place, so React Compiler needs the data version to read them again
function readMechanisms(
	layouts: readonly (readonly [string, MechanismLayout])[],
	time: number | undefined,
	_dataVersion: number,
): ReadonlyMap<string, Mechanism | undefined> {
	return new Map(
		layouts.map(([name, layout]) => [name, time === undefined ? undefined : readMechanism(layout, time)] as const),
	);
}

/** The mechanisms of the bound entries at the cursor, `undefined` for ones without a value */
export function useMechanisms(bindings: readonly WidgetBinding[]): ReadonlyMap<string, Mechanism | undefined> {
	const time = useCursorTime();
	const dataVersion = useDataVersion();
	const entries = useEntries();
	const names = [
		...new Set(bindings.flatMap((binding) => (binding.entry?.kind === 'mechanism2d' ? [binding.name] : []))),
	].join('\n');
	// oxlint-disable-next-line studio/no-manual-memo -- Without it, React Compiler reruns this whenever `time` changes
	const layouts = useMemo(
		() => (names === '' ? [] : names.split('\n').map((name) => [name, mechanismLayout(name, entries)] as const)),
		[names, entries],
	);
	return readMechanisms(layouts, time, dataVersion);
}
