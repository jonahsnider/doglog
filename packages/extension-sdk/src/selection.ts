import type { snapshot } from './client.ts';
import type { Catalog, Source, Entry } from './protocol.ts';
import { resolveResource, type EntryResourceRef, type SourceResourceRef } from './resources.ts';
type Snapshot = ReturnType<typeof snapshot.get>;
/** A source from the catalog, its ID or a saved reference to it. */
export type SourceRef = Source | SourceResourceRef | string;
/** An entry from the catalog, its name in the primary source or a saved reference to it. */
export type EntryRef = Entry | EntryResourceRef | string | undefined;
/** ID of the source picked, the primary one by default. `undefined` for a reference to one that isn't open. */
export function sourceId(catalog: Catalog, source?: SourceRef) {
	if (source === undefined) return catalog.sources[0]?.id;
	if (typeof source === 'string') return source;
	return source.type === 'source' ? resolveResource(catalog, source)?.id : source.id;
}
export function entries({ catalog }: Pick<Snapshot, 'catalog'>, source?: SourceRef) {
	const id = sourceId(catalog, source);
	return catalog.entries.filter((entry) => entry.source.id === id);
}
export function resolve(data: Pick<Snapshot, 'catalog' | 'bySource'>, entry: EntryRef, source?: SourceRef) {
	if (typeof entry === 'string') return find(data, entry, source);
	// Logged types are arbitrary, so an entry's own `type` can be anything
	return entry && !('id' in entry) ? find(data, entry.name, entry.source) : entry;
}
function find(data: Pick<Snapshot, 'catalog' | 'bySource'>, name: string, source?: SourceRef) {
	const id = sourceId(data.catalog, source);
	return id === undefined ? undefined : data.bySource.get(id)?.get(name);
}
export function bindings(data: Pick<Snapshot, 'config' | 'byId'>, name: string) {
	const ids = Object.hasOwn(data.config.bindings, name) ? data.config.bindings[name] : undefined;
	return ids?.flatMap((id) => data.byId.get(id) ?? []) ?? [];
}
