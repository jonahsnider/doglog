// What a scope is told about Studio's sources and the histories it watches
import { type Entry, getVisibleEntries, originalData } from '@/data/data-store';
import type { DataSet } from '@/data/data-set';
import { FieldEntry } from '@/data/field-entry';
import { type Samples, transferables } from '@/data/samples';
import { getSources, sourceData, sourceId, visibleSources } from '@/data/source-store';
import type { HistoryUpdate, MirroredEntry, MirroredSource } from './protocol';

// Every scope lists the same entries, so they're only listed again when a source gets new ones
const listings = new WeakMap<ReadonlyMap<string, Entry>, readonly MirroredEntry[]>();

function listEntries(map: ReadonlyMap<string, Entry>): readonly MirroredEntry[] {
	let listed = listings.get(map);
	if (!listed) {
		listed = Array.from(map.values(), (entry) => {
			const { name, type } = entry;
			return entry instanceof FieldEntry
				? { name, type, metadata: {}, field: { root: entry.root.name, path: entry.path, unit: entry.unit } }
				: { name, type, metadata: entry.metadata };
		});
		listings.set(map, listed);
	}
	return listed;
}

type ShownSource = { readonly id: string; readonly data: DataSet; readonly map: ReadonlyMap<string, Entry> };

export function shownSources(): ShownSource[] {
	const sources = visibleSources(getSources());
	return getVisibleEntries().flatMap(({ data, map }) => {
		// A replay of live history shows a copy of it
		const original = originalData(data);
		const source = sources.find((other) => sourceData(other) === original);
		return source ? [{ id: sourceId(source), data, map }] : [];
	});
}

export function describeSources(shown: readonly ShownSource[]): MirroredSource[] {
	const sources = visibleSources(getSources());
	return shown.map(({ id, data, map }) => {
		const source = sources.find((other) => sourceId(other) === id)!;
		return {
			id,
			type: source.type,
			name: source.type === 'log' ? source.fileName : 'Live',
			status: source.status,
			waitingForData: source.type === 'live' && source.waitingForData === true,
			entries: listEntries(map),
			schemas: data.structSchemas,
		};
	});
}

/** What a scope was sent of an entry's history */
export type Sent = { samples: Samples; rewrites: number; length: number };

/** The samples added to a history since it was sent, or all of them if earlier ones changed */
export function historyUpdate(source: string, name: string, samples: Samples, sent: Sent | undefined) {
	const { length, rewrites } = samples;
	if (sent?.samples !== samples || sent.rewrites !== rewrites || sent.length > length) {
		const reset = samples.copy().toTransfer();
		return { update: { source, name, reset } satisfies HistoryUpdate, transfer: transferables(reset) };
	}
	if (sent.length === length) {
		return undefined;
	}
	const added = Array.from({ length: length - sent.length }, (_, index) => sent.length + index);
	return {
		update: {
			source,
			name,
			timestamps: added.map((index) => samples.timestamps[index]!),
			values: added.map((index) => samples.value(index)),
		} satisfies HistoryUpdate,
		transfer: [],
	};
}
