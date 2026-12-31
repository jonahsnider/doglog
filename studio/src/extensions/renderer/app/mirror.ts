// Studio's sources inside an extension's frame. Entries are listed right away, and their samples are asked for when a
// widget first reads them, so a frame only gets the history it draws.
import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import type { DataSet } from '@/data/data-set';
import { createDataSet, type Entry } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { createSamples, fromTransfer, type Samples, type Value } from '@/data/samples';
import { type LogSource, sourceState, updateSources } from '@/data/source-store';
import type { HistoryUpdate, MirroredEntry, MirroredSource, MirroredTimes, ScopeRequest } from '../protocol';

/** How long every widget has to read what it shows again after one is removed (ms), see `releaseUnread()` */
const readWithin = 1000;

/** An entry whose samples Studio sends once they're read */
class MirrorEntry implements Entry {
	readonly name: string;
	readonly type: string;
	readonly kind: Entry['kind'];
	metadata: Entry['metadata'];
	private readonly history: Samples;
	private readonly onRead: () => void;

	constructor({ name, type, metadata }: MirroredEntry, onRead: () => void, history?: Samples) {
		this.name = name;
		this.type = type;
		this.kind = getEntryKind(type);
		this.metadata = metadata;
		this.onRead = onRead;
		this.history = history ?? createSamples(this.kind);
	}

	get samples(): Samples {
		this.onRead();
		return this.history;
	}

	append(timestamps: readonly number[], values: readonly Value[]): void {
		for (const [index, timestamp] of timestamps.entries()) {
			this.history.push(timestamp, values[index]!);
		}
	}
}

type Mirror = {
	readonly data: DataSet;
	/** Entries as Studio lists them, in the order their fields need them */
	listed: readonly MirroredEntry[];
	readonly entries: Map<string, Entry>;
	/** When each watched entry was last read */
	readonly read: Map<string, number>;
};

export function createMirror(send: (request: ScopeRequest) => void) {
	const mirrors = new Map<string, Mirror>();

	function entryFor(source: string, mirror: Mirror, listed: MirroredEntry, history?: Samples): Entry {
		const root = listed.field && mirror.entries.get(listed.field.root);
		if (listed.field && root) {
			return new FieldEntry(root, listed.field.path, listed.type, listed.field.unit);
		}
		const { name } = listed;
		return new MirrorEntry(
			listed,
			() => {
				if (!mirror.read.has(name)) {
					send({ type: 'watch', source, name, active: true });
				}
				mirror.read.set(name, performance.now());
			},
			history,
		);
	}

	/** Replaces entries, and the fields that read them, so widgets start over with the new ones */
	function replace(
		source: string,
		mirror: Mirror,
		names: ReadonlySet<string>,
		histories: ReadonlyMap<string, Samples | undefined>,
	) {
		const previous: Entry[] = [];
		const next: Entry[] = [];
		for (const listed of mirror.listed) {
			if (names.has(listed.name) || (listed.field && names.has(listed.field.root))) {
				const old = mirror.entries.get(listed.name);
				const entry = entryFor(source, mirror, listed, histories.get(listed.name));
				if (old) {
					previous.push(old);
				}
				mirror.entries.set(listed.name, entry);
				next.push(entry);
			}
		}
		mirror.data.setExtensionEntries(previous, next);
	}

	function setSources(sources: readonly MirroredSource[]): void {
		const open = new Set(sources.map(({ id }) => id));
		for (const id of mirrors.keys()) {
			if (!open.has(id)) {
				mirrors.delete(id);
				sourceState.logData.delete(id);
			}
		}
		for (const { id, type, entries, schemas } of sources) {
			let mirror = mirrors.get(id);
			if (!mirror) {
				mirror = { data: createDataSet(), listed: [], entries: new Map(), read: new Map() };
				mirrors.set(id, mirror);
			}
			if (type === 'live') {
				sourceState.liveData = mirror.data;
			} else {
				sourceState.logData.set(id, mirror.data);
			}
			for (const [name, schema] of schemas) {
				mirror.data.structSchemas.set(name, schema);
			}
			const before = new Map(mirror.listed.map((entry) => [entry.name, JSON.stringify(entry)]));
			const names = new Set(entries.map(({ name }) => name));
			const removed = [...mirror.entries.values()].filter(({ name }) => !names.has(name));
			for (const { name } of removed) {
				mirror.entries.delete(name);
				if (mirror.read.delete(name)) {
					send({ type: 'watch', source: id, name, active: false });
				}
			}
			if (removed.length > 0) {
				mirror.data.setExtensionEntries(removed, []);
			}
			mirror.listed = entries;
			const changed = new Set(
				entries.filter((entry) => before.get(entry.name) !== JSON.stringify(entry)).map(({ name }) => name),
			);
			if (changed.size > 0) {
				// Studio sends a watched entry's samples again with its new type
				replace(id, mirror, changed, new Map());
			}
		}
		const live = sources.find(({ type }) => type === 'live');
		if (!live) {
			sourceState.liveData = undefined;
		}
		updateSources({
			// The robot's address stays in Studio
			live:
				live && live.status !== 'loading' && live.status !== 'loaded'
					? { type: 'live', host: 'Live', status: live.status, waitingForData: live.waitingForData }
					: undefined,
			logs: sources.flatMap(({ id, type, name, status }): LogSource[] =>
				type === 'log' ? [{ type, id, fileName: name, status: status === 'loading' ? status : 'loaded' }] : [],
			),
		});
	}

	function setTimes(times: readonly MirroredTimes[]): void {
		for (const { source, range, gaps, disconnectedAt } of times) {
			const data = mirrors.get(source)?.data;
			if (data) {
				data.start = range?.start;
				data.end = range?.end;
				data.gaps.splice(0, data.gaps.length, ...gaps);
				data.disconnectedAt = disconnectedAt;
				data.changed();
			}
		}
	}

	function setHistories(updates: readonly HistoryUpdate[]): void {
		const resets = new Map<string, Map<string, Samples | undefined>>();
		for (const update of updates) {
			const mirror = mirrors.get(update.source);
			const entry = mirror?.entries.get(update.name);
			if (!mirror || !(entry instanceof MirrorEntry)) {
				continue;
			}
			if ('reset' in update) {
				const { reset } = update;
				const histories = resets.get(update.source) ?? new Map<string, Samples | undefined>();
				resets.set(update.source, histories);
				// Starts over empty when the history was cleared. A struct announced before its first packet has no schema to
				// read samples with yet.
				histories.set(update.name, reset.length > 0 ? fromTransfer(reset) : undefined);
			} else {
				// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Studio reads them from its own samples
				entry.append(update.timestamps, update.values as readonly Value[]);
				mirror.data.changed();
			}
		}
		for (const [source, histories] of resets) {
			replace(source, mirrors.get(source)!, new Set(histories.keys()), histories);
		}
	}

	/**
	 * Stop receiving what only a removed widget read. Draws the other widgets again to see which entries they still read,
	 * since widgets also read entries they aren't bound to, ex. the ones in a mechanism.
	 */
	function releaseUnread(): void {
		const start = performance.now();
		for (const { data } of mirrors.values()) {
			data.changed();
		}
		window.setTimeout(() => {
			for (const [source, mirror] of mirrors) {
				const unread = new Set([...mirror.read].filter(([, time]) => time < start).map(([name]) => name));
				for (const name of unread) {
					mirror.read.delete(name);
					send({ type: 'watch', source, name, active: false });
				}
				if (unread.size > 0) {
					replace(source, mirror, unread, new Map());
				}
			}
		}, readWithin);
	}

	return { setSources, setTimes, setHistories, releaseUnread };
}
