import { acceptsEntry } from '@doglog/dashboards/widgets/widget-definition';
import { ComputedEntry } from '@/data/computed-entry';
import { type Entry, getVisibleEntries } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { getSources, sourceState } from '@/data/source-store';
import { partialSources } from '@/entries/entry-sources';
import { entrySearchKeys } from '@/entries/search';
import { defaultWidgetTypeId, liveTunable, widgetTypes } from '@/widgets/registry';

/** The visible entries, with what the native entry browsers need to list, search, and bind them */
export function entryMetadata(computed = false) {
	const entries = new Map<string, Entry>();
	const visible = getVisibleEntries();
	const partial = partialSources(visible, getSources());
	for (const { map } of visible) {
		for (const [name, entry] of map) {
			if (!entries.has(name)) {
				entries.set(name, entry);
			}
		}
	}
	// Reading a derived field's samples materializes its entire history.
	return [...entries.values()]
		.filter(
			(entry) =>
				entry.kind !== 'unsupported' &&
				(computed || !(entry instanceof ComputedEntry && entry.defined)) &&
				(sourceState.liveData?.entries.get(entry.name) === entry ||
					(entry instanceof FieldEntry ? entry.root : entry).samples.length > 0),
		)
		.map((entry) => {
			const { name } = entry;
			const widget = defaultWidgetTypeId(entry);
			const searchAliases =
				entrySearchKeys
					.map((key) => key(entry))
					.filter(Boolean)
					.join(' ') || null;
			const compatible = widgetTypes.filter((type) => acceptsEntry(type, entry)).map((type) => type.id);
			const fieldRoot = entry instanceof FieldEntry ? entry.root.name : null;
			const tunable = liveTunable(entry);
			return { name, widget, compatible, searchAliases, fieldRoot, tunable, sources: partial.get(name) ?? null };
		});
}
