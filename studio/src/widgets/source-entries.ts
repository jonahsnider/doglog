import { useSelector } from '@tanstack/react-store';
import { useMemo } from 'react';
import { findShownEntry } from '@/data/computed-entry';
import { type Entry, getVisibleEntries, useVisibleEntries, type VisibleEntries } from '@/data/data-store';
import { type Source, sourceData, sourceId, sourcesStore, visibleSources } from '@/data/source-store';
import { shortSourceLabel } from '@/sidebar/source-labels';
import type { Widget } from '@doglog/dashboards/panes/layout';
import type { WidgetType } from '@/widgets/widget-type';
import { fieldEntryParts, type Binding, type BindingSource } from '@doglog/dashboards/widgets/bindings';

/** What a binding pinned to a source is saved with, see `Binding.pin` */
export function pinName(source: Source): string {
	return source.type === 'live' ? 'Live' : source.fileName;
}

function bindingSources(visible: readonly Source[], entries: VisibleEntries): BindingSource<Entry>[] {
	return visible.flatMap((source, index): BindingSource<Entry>[] => {
		const data = sourceData(source);
		const map = entries.find((other) => other.data === data)?.map;
		return map
			? [
					{
						id: sourceId(source),
						label: visible.length > 1 ? shortSourceLabel(source) : pinName(source),
						index,
						labeled: visible.length > 1,
						name: pinName(source),
						entryNamed: (name) => findShownEntry(map, name),
					},
				]
			: [];
	});
}

/** The visible sources to find bound entries in, see `resolveBindings()` */
export function useBindingSources(bindings?: readonly Binding[]): BindingSource<Entry>[] {
	const sources = useSelector(sourcesStore, visibleSources, {
		// A lone source has no visible label, so its loading state doesn't change the binding.
		compare: (before, after) =>
			before.length === after.length &&
			before.every((source, index) => {
				const next = after[index]!;
				return (
					source === next ||
					(before.length === 1 && sourceId(source) === sourceId(next) && pinName(source) === pinName(next))
				);
			}),
	});
	const entries = useVisibleEntries(bindings?.map(({ name }) => name));
	// oxlint-disable-next-line studio/no-manual-memo -- Panes memoize their bindings on it, so it must stay the same between renders
	return useMemo(() => bindingSources(sources, entries), [sources, entries]);
}

/** The same as `useBindingSources()`, outside React */
export function getBindingSources(): BindingSource<Entry>[] {
	return bindingSources(visibleSources(sourcesStore.get()), getVisibleEntries());
}

/** Use the same visible sources and pins for drops and menus as the entry browser. */
export function getFieldEntryParts(type: WidgetType, widget: Widget | undefined) {
	if (type.id !== 'field') {
		return undefined;
	}
	return fieldEntryParts(type, widget, () => undefined, undefined, getBindingSources());
}
