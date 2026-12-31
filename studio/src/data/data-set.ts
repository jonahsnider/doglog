// oxlint-disable max-lines -- Moving and copying data sets for other windows is kept with the data they change
import { formulaVariables } from './formula-variables';
import type { LogVideo } from '@/data/log-video';
import { formulaType, getEntryKind, protobufMessage } from '@doglog/dashboards/data/entry-kind';
import type { ProtobufValue } from 'wpilog-parser';
import type { StructDeclaration } from 'wpilib-struct';
import { structFieldUnit } from '@team581/log-formula';
import { AliasEntry } from './alias-entry';
import { ProcessorEntry } from './processor-entry';
import { ComputedEntry } from '@/data/computed-entry';
import type { Entry, TimeRange } from '@/data/data-store';
import { type FieldKey, FieldEntry, protobufFieldType, structFieldType } from '@/data/field-entry';
import {
	createSamples,
	maxLiveSamples,
	formulaProperty,
	fromTransfer,
	type Samples,
	type SamplesTransfer,
	StructSamples,
	type StructSchema,
	trimOldest,
	type Value,
} from '@/data/samples';

function extensionEntry(entry: Entry | undefined) {
	return entry instanceof AliasEntry || entry instanceof ProcessorEntry;
}

/** The fields found so far in a protobuf entry's values, and the fields found in each of them */
type FoundFields = Map<FieldKey, FoundFields>;

export type EntriesSnapshot = { readonly list: readonly Entry[]; readonly map: ReadonlyMap<string, Entry> };

/** A data set copied to send to another window, see `DataSet.toTransfer()` */
export type DataSetTransfer = {
	entries: {
		name: string;
		type: string;
		samples: SamplesTransfer;
		metadata: Readonly<Record<string, unknown>>;
		embeddedLog?: Uint8Array<ArrayBuffer>;
		video?: LogVideo;
	}[];
	structSchemas: [string, readonly StructDeclaration[]][];
	gaps: TimeRange[];
	disconnectedAt: number | undefined;
	start: number | undefined;
	end: number | undefined;
	offset: number;
};

/**
 * The entries and samples of one source, a log or the live session. Kept out of React state, the active data set is
 * published to React once per frame.
 */
export class DataSet {
	readonly entries = new Map<string, Entry>();
	/** Names available for browsing and binding while the worker decodes their samples. */
	logCatalog: ReadonlyMap<string, Entry> | undefined;

	/** Struct schemas by struct name, ex. `Pose2d` */
	readonly structSchemas: Map<string, readonly StructDeclaration[]>;
	/** When the live session, or the live session a log recorded, was disconnected, sorted. Gaps still going on aren't included. */
	readonly gaps: TimeRange[] = [];
	/** When the live connection dropped, `undefined` while connected */
	disconnectedAt: number | undefined;
	start: number | undefined;
	end: number | undefined;
	/** How far (µs) samples have been moved from the source's own clock, see `shift()` */
	offset = 0;
	/** Published once per frame */
	snapshot: EntriesSnapshot = { list: [], map: new Map() };
	timeRange: TimeRange | undefined;
	// Samples added with `addSample` since the last trim, an upper bound on how many samples are stored
	private sampleCount = 0;
	// `.type` entries whose group hasn't been checked for a Mechanism2d yet, see `addMechanismEntries()`
	private readonly uncheckedTypeEntries = new Set<Entry>();
	// Logged arrays, how many of their samples were checked, and the longest value in them
	private readonly arrays = new Map<Entry, { checked: number; length: number }>();
	// Struct entries whose fields haven't been added yet, until their schema arrives
	private readonly unexpandedStructs = new Set<Entry>();
	// Protobuf entries, how many of their samples were checked, and the fields found in them
	private readonly protobufs = new Map<Entry, { checked: number; fields: FoundFields }>();
	// Computed entries the viewed dashboard defines, see `setDefinedFormulas()`
	variables: ReadonlyMap<string, Entry> = new Map();
	private readonly defined = new Map<string, ComputedEntry>();
	private entriesChanged = false;
	private dataChanged = false;

	// Called with the data set when it changes, so the changes are published by the next frame
	private readonly scheduleFlush: (data: DataSet) => void;

	constructor(scheduleFlush: (data: DataSet) => void, structSchemas?: DataSet['structSchemas']) {
		this.scheduleFlush = scheduleFlush;
		this.structSchemas = new Map(structSchemas);
	}

	/** Add an entry, or replace it with an empty entry if its type changed. Updates the entry's metadata when `metadata` is given. */
	addEntry(name: string, loggedType: string, initialSamples?: Samples, metadata?: Record<string, unknown>): Entry {
		let existing = this.entries.get(name);
		// A logged entry replaces one the dashboard or an extension defines
		if (extensionEntry(existing) || (existing instanceof ComputedEntry && existing.defined)) {
			this.defined.delete(name);
			existing = undefined;
		}
		// Formulas are string entries marked in their metadata, values without metadata keep what the entry is
		const type =
			loggedType === 'string' &&
			(metadata === undefined ? existing instanceof ComputedEntry : metadata[formulaProperty] === 1)
				? formulaType
				: loggedType;
		// A logged entry replaces a field entry with the same name. A computed entry's type is its result's.
		const existingType = existing instanceof ComputedEntry ? formulaType : existing?.type;
		if (existing !== undefined && existingType === type && !(existing instanceof FieldEntry)) {
			if (metadata !== undefined) {
				this.setMetadata(existing, metadata);
			}
			return existing;
		}
		if (existing) {
			this.removeFields(existing);
		}

		const samples = initialSamples ?? createSamples(getEntryKind(loggedType));
		// The logged formulas of a computed entry are its own samples
		const entry: Entry =
			type === formulaType
				? new ComputedEntry(name, samples, metadata ?? {}, this)
				: { name, type, kind: getEntryKind(type), samples, metadata: metadata ?? {} };
		this.entries.set(name, entry);
		if (protobufMessage(type) !== undefined) {
			this.protobufs.set(entry, { checked: 0, fields: new Map() });
		} else if (entry.kind === 'struct' && !(entry instanceof ComputedEntry)) {
			// A computed struct's fields aren't listed as entries
			this.unexpandedStructs.add(entry);
		} else if (entry.kind.endsWith('[]')) {
			this.arrays.set(entry, { checked: 0, length: 0 });
		}
		if (name.endsWith('/.type')) {
			this.uncheckedTypeEntries.add(entry);
		}
		this.entriesChanged = true;
		this.scheduleFlush(this);
		return entry;
	}

	/**
	 * Calculate the viewed dashboard's computed entries from this source's entries, replacing the ones it defined before.
	 * Logged entries with the same name are kept instead.
	 */
	setDefinedFormulas(
		formulas: ReadonlyMap<string, { readonly formula: string; readonly unit?: string | undefined }>,
		variables: ReadonlyMap<string, unknown> = new Map(),
	): void {
		this.variables = formulaVariables(this, variables);
		let changed = false;
		for (const [name, entry] of this.defined) {
			const definition = formulas.get(name);
			if (
				definition === undefined ||
				definition.formula !== entry.formula ||
				definition.unit !== entry.logged['unit']
			) {
				this.defined.delete(name);
				this.entries.delete(name);
				changed = true;
			}
		}
		for (const [name, { formula, unit }] of formulas) {
			if (!this.entries.has(name) || extensionEntry(this.entries.get(name))) {
				const samples = createSamples('string');
				samples.push(0, formula);
				const entry = new ComputedEntry(name, samples, unit === undefined ? {} : { unit }, this, true);
				this.defined.set(name, entry);
				this.entries.set(name, entry);
				changed = true;
			}
		}
		if (changed) {
			this.entriesChanged = true;
			this.scheduleFlush(this);
		}
	}

	/** Give entries new names, ex. a HOOT log's devices named by a robot project, see `nameDevices()` */
	renameEntries(names: ReadonlyMap<Entry, string>): void {
		if (names.size === 0) {
			return;
		}
		// Removed first, so entries can trade names
		for (const entry of names.keys()) {
			this.entries.delete(entry.name);
		}
		for (const [entry, name] of names) {
			// Entries are looked up by name, so only the data set renames them
			(entry as { name: string }).name = name;
			this.entries.set(name, entry);
		}
		this.entriesChanged = true;
		this.scheduleFlush(this);
	}

	/** Replace an entry's metadata, ex. when NT4 topic properties change */
	setMetadata(entry: Entry, metadata: Record<string, unknown>): void {
		if (extensionEntry(entry)) {
			return;
		}
		entry.metadata = metadata;
		// Widgets re-render on data changes, metadata can change how they show values
		this.changed();
	}

	/** Add a struct schema, so entries of that struct get an entry for each field */
	addStructSchema(name: string, fields: readonly StructDeclaration[]): void {
		this.structSchemas.set(name, fields);
		this.changed();
	}

	/** Add a sample to an entry's history, dropping the oldest history once it gets too large */
	addSample(entry: Entry, timestamp: number, value: Value): void {
		(entry instanceof ComputedEntry ? entry.formulas : entry.samples).push(timestamp, value);
		this.sampleAdded(timestamp);
	}

	addStruct(entry: Entry, timestamp: number, bytes: Uint8Array, schema: StructSchema): boolean {
		if (!(entry.samples instanceof StructSamples) || !entry.samples.pushBytes(timestamp, bytes, schema)) {
			return false;
		}
		this.sampleAdded(timestamp);
		return true;
	}

	private sampleAdded(timestamp: number): void {
		this.extendTimeRange(timestamp, timestamp);
		this.sampleCount++;
		if (this.sampleCount > maxLiveSamples) {
			this.trimHistory();
		}
	}

	/** Widen the time range to include `first` through `last`, call after adding samples directly to `Entry.samples` */
	extendTimeRange(first: number, last: number): void {
		this.start ??= first;
		this.end = this.end === undefined ? last : Math.max(this.end, last);
		this.changed();
	}

	/** Set the start of the source, by default it's the first sample */
	setStartTime(time: number): void {
		this.start = time;
		this.changed();
	}

	/**
	 * Move every sample `delta` µs later, ex. to line a log up with other sources. Sources in a window share one clock, so
	 * widgets read them all at the cursor time. `offset` is how far the data has been moved from its own clock in total.
	 */
	shift(delta: number): void {
		if (delta === 0) {
			return;
		}
		this.offset += delta;
		const shifted = new Set<Float64Array>();
		for (const samples of this.uniqueSamples()) {
			if (!shifted.has(samples.timestamps)) {
				shifted.add(samples.timestamps);
				for (let index = 0; index < samples.length; index++) {
					samples.timestamps[index]! += delta;
				}
			}
			// Field entries and anything else that copied the samples start over
			samples.rewrites++;
		}
		for (const [index, gap] of this.gaps.entries()) {
			this.gaps[index] = { start: gap.start + delta, end: gap.end + delta };
		}
		if (this.disconnectedAt !== undefined) {
			this.disconnectedAt += delta;
		}
		if (this.start !== undefined) {
			this.start += delta;
		}
		if (this.end !== undefined) {
			this.end += delta;
		}
		this.changed();
	}

	/** When robot code wasn't connected to the live session, including from when it dropped if it's still gone */
	disconnectedTimes(): TimeRange[] {
		return this.disconnectedAt === undefined
			? this.gaps
			: [...this.gaps, { start: this.disconnectedAt, end: Number.POSITIVE_INFINITY }];
	}

	/** Record that the live connection dropped at `time` */
	disconnect(time: number): void {
		this.disconnectedAt ??= time;
	}

	/** Record that the live connection was made at `time`, adding a gap since it dropped */
	connect(time: number): void {
		if (this.disconnectedAt !== undefined && this.disconnectedAt < time) {
			this.gaps.push({ start: this.disconnectedAt, end: time });
			this.changed();
		}
		this.disconnectedAt = undefined;
	}

	setLogCatalog(catalog: ReadonlyMap<string, Entry> | undefined): void {
		if (catalog === this.logCatalog) {
			return;
		}
		this.logCatalog = catalog;
		this.entriesChanged = true;
		this.scheduleFlush(this);
	}

	/** Publish changes made since the last frame. Returns whether the entries and the data changed. */
	publish(): { entries: boolean; data: boolean } {
		this.addMechanismEntries();
		this.addFieldEntries();
		const changes = { entries: this.entriesChanged, data: this.dataChanged };
		if (this.entriesChanged) {
			this.entriesChanged = false;
			this.snapshot = {
				list: [...this.entries.values()].toSorted((a, b) => (a.name < b.name ? -1 : 1)),
				map: new Map(this.entries),
			};
		}
		if (this.dataChanged) {
			this.dataChanged = false;
			this.timeRange =
				this.start === undefined || this.end === undefined
					? undefined
					: { start: this.start, end: Math.max(this.start, this.end) };
		}
		return changes;
	}

	/** Copy the data to send to another window. Entries the data set adds itself, like struct fields, are added again there. */
	toTransfer(): DataSetTransfer {
		// The other window adds its dashboard's computed entries itself
		const logged = [...this.entries.values()].filter(
			(entry) =>
				!extensionEntry(entry) &&
				!(entry instanceof FieldEntry) &&
				entry.kind !== 'mechanism2d' &&
				!(entry instanceof ComputedEntry && entry.defined),
		);
		return {
			// oxlint-disable-next-line oxc/no-map-spread -- Each entry is copied anyway, to send to the other window
			entries: logged.map((entry) => ({
				// The other window names devices itself
				name: entry.device?.original ?? entry.name,
				type: entry.type,
				// Computed entries are calculated again there
				...(entry instanceof ComputedEntry
					? { samples: entry.formulas.copy().toTransfer(), metadata: entry.logged }
					: { samples: entry.samples.copy().toTransfer(), metadata: entry.metadata }),
				...(entry.video && { video: entry.video }),
				...(entry.embeddedLog && { embeddedLog: entry.embeddedLog }),
			})),
			structSchemas: [...this.structSchemas],
			gaps: [...this.gaps],
			disconnectedAt: this.disconnectedAt,
			start: this.start,
			end: this.end,
			offset: this.offset,
		};
	}

	/** Add the data another window sent, see `toTransfer()`. Call on an empty data set. */
	addTransfer(transfer: DataSetTransfer): void {
		for (const [name, fields] of transfer.structSchemas) {
			this.structSchemas.set(name, fields);
		}
		for (const { name, type, samples, metadata, video, embeddedLog } of transfer.entries) {
			// Before the first packet an announced struct has no schema in its sample transfer.
			const history = samples.length === 0 && type.startsWith('struct:') ? undefined : fromTransfer(samples);
			const entry = this.addEntry(name, type, history, { ...metadata });
			if (video) {
				entry.video = video;
			}
			if (embeddedLog) {
				entry.embeddedLog = embeddedLog;
			}
		}
		this.gaps.push(...transfer.gaps);
		this.disconnectedAt = transfer.disconnectedAt;
		this.start = transfer.start;
		this.end = transfer.end;
		this.offset = transfer.offset;
		this.changed();
	}

	/** Copy the displayed history for replay while the live data set keeps receiving and dropping samples. */
	copyForReplay(): DataSet {
		const replay = new DataSet(this.scheduleFlush, this.structSchemas);
		replay.start = this.start;
		replay.end = this.end;
		const histories = new Map<Samples, Samples>();
		const recorded = this.snapshot.list.filter((entry) => !extensionEntry(entry));
		const list = recorded.map((entry) => {
			let copy: Entry;
			if (entry instanceof FieldEntry) {
				// Roots sort before their fields, which stay lazy and read the copied samples.
				copy = new FieldEntry(replay.entries.get(entry.root.name)!, entry.path, entry.type, entry.unit);
			} else if (entry instanceof ComputedEntry) {
				// Calculated again from the copied inputs
				const computed = new ComputedEntry(entry.name, entry.formulas.copy(), entry.logged, replay, entry.defined);
				if (entry.defined) {
					replay.defined.set(computed.name, computed);
				}
				copy = computed;
			} else {
				const from = entry.samples;
				const samples = histories.get(from) ?? from.copy();
				histories.set(from, samples);
				copy = { ...entry, samples };
			}
			replay.entries.set(copy.name, copy);
			return copy;
		});
		replay.snapshot = { list, map: replay.entries };
		replay.gaps.push(...this.gaps);
		replay.timeRange = this.timeRange;
		return replay;
	}

	setExtensionEntries(previous: readonly Entry[], next: readonly Entry[]): void {
		for (const entry of previous) {
			if (this.entries.get(entry.name) === entry) {
				this.entries.delete(entry.name);
			}
		}
		for (const entry of next) {
			this.entries.set(entry.name, entry);
		}
		this.entriesChanged = true;
		this.changed();
	}

	changed(): void {
		this.dataChanged = true;
		this.scheduleFlush(this);
	}

	// Mechanism2d entries share their `.type` entry's samples, which must only be counted and trimmed once.
	// Field and computed entries make their samples from logged entries as they're read, and start over when those are
	// trimmed. Computed entries' logged samples are their formulas.
	private uniqueSamples(): Samples[] {
		// Formulas the dashboard defines aren't history
		const logged = [...this.entries.values()].filter(
			(entry) =>
				!extensionEntry(entry) && !(entry instanceof FieldEntry) && !(entry instanceof ComputedEntry && entry.defined),
		);
		return [...new Set(logged.map((entry) => (entry instanceof ComputedEntry ? entry.formulas : entry.samples)))];
	}

	/** Drop the oldest history if there's too much, ex. after adding a restored live session's samples directly */
	trimHistory(): void {
		const samples = this.uniqueSamples();
		this.sampleCount = samples.reduce((total, item) => total + item.length, 0);
		if (this.sampleCount > maxLiveSamples) {
			// Drop 10% extra so trimming (which copies every sample) only happens occasionally
			this.sampleCount -= trimOldest(samples, this.sampleCount - maxLiveSamples * 0.9);
		}
	}

	/**
	 * Add a `Mechanism2d` entry for each group of entries with a `.type` entry set to `Mechanism2d`, named after the group,
	 * once the `.type` entry has a value. Widgets read the group's entries through it, see `@/data/mechanism`.
	 */
	private addMechanismEntries(): void {
		for (const typeEntry of this.uncheckedTypeEntries) {
			const type = typeEntry.samples.value(0);
			if (type === undefined) {
				continue;
			}
			this.uncheckedTypeEntries.delete(typeEntry);

			const name = typeEntry.name.slice(0, -'/.type'.length);
			if (
				type === 'Mechanism2d' &&
				name !== '' &&
				this.entries.get(typeEntry.name) === typeEntry &&
				(!this.entries.has(name) || extensionEntry(this.entries.get(name)))
			) {
				// Shares the `.type` entry's samples, so it has a value from when the mechanism was first logged
				this.entries.set(name, {
					name,
					type: 'Mechanism2d',
					kind: 'mechanism2d',
					samples: typeEntry.samples,
					metadata: {},
				});
				this.entriesChanged = true;
			}
		}
	}

	/**
	 * Add an entry for each element of logged arrays, up to the longest value logged so far, each field of structs
	 * whose schema is known, and each field of protobuf messages logged so far, nested as deep as they go. See `FieldEntry`.
	 */
	private addFieldEntries(): void {
		for (const [entry, protobuf] of this.protobufs) {
			const { samples } = entry;
			const { length } = samples;
			// Trimmed live history, check what's left
			if (protobuf.checked > length) {
				protobuf.checked = 0;
			}
			for (let index = protobuf.checked; index < length; index++) {
				this.addProtobufFields(entry, [], samples.value(index), protobuf.fields);
			}
			protobuf.checked = length;
		}

		for (const [entry, array] of this.arrays) {
			const { samples } = entry;
			const { length } = samples;
			// Trimmed live history, check what's left
			if (array.checked > length) {
				array.checked = 0;
			}
			let longest = array.length;
			for (let index = array.checked; index < length; index++) {
				longest = Math.max(longest, samples.lengthAt(index));
			}
			for (let index = array.length; index < longest; index++) {
				this.addField(entry, index, entry.type.slice(0, -'[]'.length));
			}
			array.checked = length;
			array.length = longest;
		}

		// Nested structs added while expanding one are expanded in the same loop
		for (const entry of this.unexpandedStructs) {
			const fields = this.structSchemas.get(entry.type.slice('struct:'.length));
			if (fields === undefined) {
				continue;
			}
			this.unexpandedStructs.delete(entry);
			for (const field of fields) {
				const type = structFieldType(field);
				this.addField(entry, field.name, type, type.endsWith('[]') ? field.arraySize : undefined);
			}
		}
	}

	/** Add a field entry, and the elements of struct array fields, which have a fixed `length` */
	private addField(parent: Entry, key: FieldKey, type: string, length?: number): void {
		const unit =
			typeof key === 'string' && parent.type.startsWith('struct:')
				? structFieldUnit(parent.type.slice('struct:'.length), key)
				: undefined;
		const field =
			parent instanceof FieldEntry
				? new FieldEntry(parent.root, [...parent.path, key], type, unit)
				: new FieldEntry(parent, [key], type, unit);
		if (this.entries.has(field.name) && !extensionEntry(this.entries.get(field.name))) {
			return;
		}
		this.entries.set(field.name, field);
		this.entriesChanged = true;
		if (field.kind === 'struct') {
			this.unexpandedStructs.add(field);
		}
		for (let index = 0; index < (length ?? 0); index++) {
			this.addField(field, index, type.slice(0, -'[]'.length));
		}
	}

	/**
	 * Add a field entry for each field in a protobuf value, and each element of its repeated fields, that wasn't found in
	 * earlier values. Proto3 leaves out unset messages, and repeated fields vary in length, so every value is checked.
	 * `path` is where `value` is in the logged entry's values, it's changed while checking and restored after.
	 */
	private addProtobufFields(root: Entry, path: FieldKey[], value: ProtobufValue | undefined, found: FoundFields): void {
		if (typeof value !== 'object' || value instanceof Uint8Array) {
			return;
		}
		for (const [key, field] of Array.isArray(value) ? value.entries() : Object.entries(value)) {
			let fields = found.get(key);
			path.push(key);
			if (fields === undefined) {
				const type = protobufFieldType(field);
				if (type !== undefined) {
					fields = new Map();
					found.set(key, fields);
					const entry = new FieldEntry(root, [...path], type);
					// A logged entry with the same name stays
					if (!this.entries.has(entry.name) || extensionEntry(this.entries.get(entry.name))) {
						this.entries.set(entry.name, entry);
						this.entriesChanged = true;
					}
				}
			}
			if (fields !== undefined) {
				this.addProtobufFields(root, path, field, fields);
			}
			path.pop();
		}
	}

	/** Remove the field entries of an entry that's being replaced */
	private removeFields(entry: Entry): void {
		this.arrays.delete(entry);
		this.unexpandedStructs.delete(entry);
		this.protobufs.delete(entry);
		const prefix = `${entry.name}/`;
		for (const [name, other] of this.entries) {
			if (other instanceof FieldEntry && name.startsWith(prefix)) {
				this.entries.delete(name);
				this.unexpandedStructs.delete(other);
			}
		}
	}
}
