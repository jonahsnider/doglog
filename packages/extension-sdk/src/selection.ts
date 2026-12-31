import type { snapshot } from './client.ts';
import type { Source, Entry } from './protocol.ts';
type Snapshot = ReturnType<typeof snapshot.get>;
export type SourceRef = Source | string;
export type EntryRef = Entry | string | undefined;
export function entries({ catalog }: Pick<Snapshot, 'catalog'>, source?: SourceRef) {
	const id = typeof source === 'string' ? source : (source?.id ?? catalog.sources[0]?.id);
	return catalog.entries.filter((entry) => entry.source.id === id);
}
export function resolve(data: Snapshot, entry: EntryRef, source?: SourceRef) {
	if (typeof entry !== 'string') return entry;
	const id = typeof source === 'string' ? source : (source?.id ?? data.catalog.sources[0]?.id);
	return id === undefined ? undefined : data.bySource.get(id)?.get(entry);
}
export function bindings(data: Pick<Snapshot, 'config' | 'byId'>, name: string) {
	const ids = Object.hasOwn(data.config.bindings, name) ? data.config.bindings[name] : undefined;
	return ids?.flatMap((id) => data.byId.get(id) ?? []) ?? [];
}
