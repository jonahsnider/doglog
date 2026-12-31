import { useSelector } from '@tanstack/react-store';
import { createContext, useMemo } from 'react';
import { type Entry, getVisibleEntries, originalData, useEntries, useVisibleEntries } from '@/data/data-store';
import { type getSources, sourceData, sourcesStore, visibleSources } from '@/data/source-store';
import { shortSourceLabel } from '@/sidebar/source-labels';

type MergedEntries = {
	/** Each entry any visible source has, from the top source that has it */
	entries: readonly Entry[];
	/** Short names of the sources that have each entry only some visible sources have */
	partial: ReadonlyMap<string, readonly string[]>;
};

const noPartial: ReadonlyMap<string, readonly string[]> = new Map();

/** Short names of the sources that have each entry only some visible sources have */
export function partialSources(
	visible: ReturnType<typeof getVisibleEntries>,
	sources: ReturnType<typeof getSources>,
): ReadonlyMap<string, readonly string[]> {
	if (visible.length <= 1) {
		return noPartial;
	}
	const labels = new Map(visibleSources(sources).map((source) => [sourceData(source), shortSourceLabel(source)]));
	const has = new Map<string, string[]>();
	for (const { data, map } of visible) {
		const label = labels.get(data) ?? '';
		for (const name of map.keys()) {
			const having = has.get(name);
			if (having) {
				having.push(label);
			} else {
				has.set(name, [label]);
			}
		}
	}
	return new Map([...has].filter(([, having]) => having.length < visible.length));
}

/** The visible sources' entries as one list, see the entry browser spec's entries from several sources */
export function useMergedEntries(): MergedEntries {
	const top = useEntries();
	const sources = useSelector(sourcesStore);
	const visible = useVisibleEntries();
	// oxlint-disable-next-line studio/no-manual-memo -- The entry tree memoizes on the merged list, so it must stay the same between renders
	return useMemo(() => {
		const catalog = visible[0]?.data.logCatalog;
		if (catalog) {
			const entries = new Map(catalog);
			for (const entry of top) {
				entries.set(entry.name, entry);
			}
			return { entries: [...entries.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1)), partial: noPartial };
		}
		if (visible.length <= 1) {
			return { entries: top, partial: noPartial };
		}
		const entries = new Map<string, Entry>();
		for (const { map } of visible) {
			for (const [name, entry] of map) {
				if (!entries.has(name)) {
					entries.set(name, entry);
				}
			}
		}
		return { entries: [...entries.values()], partial: partialSources(visible, sources) };
	}, [top, sources, visible]);
}

/** Short names of the sources that have each entry only some visible sources have, see `useMergedEntries()` */
export const PartialEntriesContext = createContext(noPartial);

/** The source of the actual row selected in the merged entry browser. */
export function entrySource(entry: Entry, sources: ReturnType<typeof getSources>) {
	const owner = getVisibleEntries().find(
		({ map, data }) => map.get(entry.name) === entry || data.logCatalog?.get(entry.name) === entry,
	)?.data;
	return owner && visibleSources(sources).find((item) => sourceData(item) === originalData(owner));
}
