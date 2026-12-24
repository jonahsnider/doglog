// oxlint-disable max-lines, max-classes-per-file -- Each kind of samples is a small class that only makes sense next to the base it extends
import { studioTopicPrefix } from '@/sharing/topics';
import { StructRegistry } from 'wpilib-struct';
import type { ProtobufPayload, ProtobufValue, StructPayload } from 'wpilog-parser';
import { type EntryKind, protobufMessage } from '@doglog/dashboards/data/entry-kind';
import { ntLogPrefix, withoutNtPrefix } from '@doglog/dashboards/data/entry-names';

/**
 * Live history keeps at most this many samples across all entries, about 160 MB of numeric samples.
 * Past the limit the oldest samples are dropped, always keeping the latest value of every entry.
 */
export const maxLiveSamples = 10_000_000;

/** A decoded value of a supported entry type */
export type Value =
	| number
	| boolean
	| string
	| number[]
	| boolean[]
	| string[]
	| StructPayload
	| StructPayload[]
	| ProtobufPayload
	| ProtobufValue[];

/** Metadata property that marks a string entry's values as formulas for a computed entry, the value is the formula language version */
export const formulaProperty = 'doglog.formula';

/**
 * Type string shown to users, ex. `Pose2d` for `struct:Pose2d`, `ProtobufPose2d` for `proto:wpi.proto.ProtobufPose2d`,
 * or `.hoot log` for `log:hoot`
 */
export function formatEntryType(type: string): string {
	const format = embeddedLogFormat(type);
	if (format !== undefined) {
		return `.${format} log`;
	}
	const message = protobufMessage(type);
	if (message !== undefined) {
		return message.slice(message.lastIndexOf('.') + 1);
	}
	return type.startsWith('struct:') ? type.slice('struct:'.length) : type;
}

/**
 * The file extension of a log embedded in an entry, ex. `hoot` for `log:hoot`, or `undefined` if the entry isn't one.
 * An embedded log is a raw entry whose records, in order, are the bytes of another log file, ex. a vendor's log.
 */
export function embeddedLogFormat(type: string): string | undefined {
	return type.startsWith('log:') ? type.slice('log:'.length).toLowerCase() : undefined;
}

/** Formats of embedded logs that Studio reads, their entries are listed under the embedded log's entry */
export const readableEmbeddedLogFormats: ReadonlySet<string> = new Set(['wpilog', 'wpilogxz', 'revlog']);

export const structSchemaPrefix = '/.schema/struct:';
export const protobufSchemaType = 'proto:FileDescriptorProto';

export function structNameFromSchemaPath(name: string): string | undefined {
	const index = name.indexOf(structSchemaPrefix);
	return index === -1 ? undefined : name.slice(index + structSchemaPrefix.length);
}

export function isSchemaType(type: string): boolean {
	return type === 'structschema' || type === protobufSchemaType;
}

/** The root schema namespace, including its NetworkTables log prefix. */
export function isSchemaPath(name: string): boolean {
	return withoutNtPrefix(name).startsWith('/.schema/');
}

/** Where live sessions put the topics of Systemcore's own NT4 server, ex. `/Systemcore/sys/cpu` for its `/sys/cpu` */
export const systemcorePrefix = '/Systemcore';

/** Studio's own topics, and robot logs' copies of them, aren't data to show */
export function isStudioEntry(name: string): boolean {
	return withoutNtPrefix(name).startsWith(studioTopicPrefix);
}

const advantageKitPrefix = '/AdvantageKit';

/** Switch between the live table and the root of a recorded log, after removing any /NT: prefix. */
export function alternateEntryName(name: string): string {
	return name.startsWith(`${advantageKitPrefix}/`)
		? name.slice(advantageKitPrefix.length)
		: `${advantageKitPrefix}${name}`;
}

/** Prefer an exact match, then the same NetworkTables topic, then its other live or recorded path. */
export function findEntry<T>(entries: ReadonlyMap<string, T>, name: string): T | undefined {
	const bare = withoutNtPrefix(name);
	const match = entries.get(name) ?? entries.get(bare === name ? `${ntLogPrefix}${name}` : bare);
	if (match !== undefined) {
		return match;
	}
	const alternate = alternateEntryName(bare);
	return entries.get(alternate) ?? entries.get(`${ntLogPrefix}${alternate}`);
}

/** Entry names always start with `/`, matching how WPILOG and NT4 names are usually written */
export function normalizeEntryName(name: string): string {
	return name.startsWith('/') ? name : `/${name}`;
}

type PackedStructs = {
	bytes: Uint8Array<ArrayBuffer>;
	offsets: Uint32Array<ArrayBuffer>;
	name: string;
	schemas: [string, string][];
	stride: number;
	array: boolean;
};

type EncodedStrings = { codes: Uint8Array<ArrayBuffer>; dictionary: string[] };

/** Samples in a form a worker or another window can be sent, see `Samples.toTransfer()` */
export type SamplesTransfer = { timestamps: Float64Array<ArrayBuffer>; length: number } & (
	| { values: Value[] }
	| { numbers: Float64Array<ArrayBuffer>; changes?: Uint32Array<ArrayBuffer> }
	| EncodedStrings
	| { items: Float64Array<ArrayBuffer>; offsets: Uint32Array<ArrayBuffer> }
	| { structs: PackedStructs; appended?: Value[] }
);

function grow<T extends Float64Array<ArrayBuffer> | Uint32Array<ArrayBuffer>>(array: T, size: number): T {
	if (size <= array.length) {
		return array;
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- A typed array's constructor makes the same type of typed array
	const grown = new (array.constructor as new (length: number) => T)(Math.max(16, size, array.length * 2));
	grown.set(array);
	return grown;
}

export function lastAtOrBefore(values: Float64Array | Uint32Array, length: number, target: number): number {
	let low = 0;
	let high = length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (values[middle]! <= target) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return low - 1;
}

/**
 * Time-ordered samples of one entry.
 * Timestamps are in microseconds, `timestamps[i]` is the time of `value(i)`, and only the first `length` items are used.
 * Numbers and arrays of numbers are kept in typed arrays, so a worker can send them without copying, see `createSamples()`.
 */
export abstract class Samples {
	timestamps: Float64Array<ArrayBuffer>;
	length: number;
	/** Changes when samples are removed or inserted before the latest one, so copies made from them know to start over */
	rewrites = 0;

	constructor(timestamps: Float64Array<ArrayBuffer>, length: number) {
		this.timestamps = timestamps;
		this.length = length;
	}

	/** The value of the sample at `index`, or `undefined` if there is none */
	abstract value(index: number): Value | undefined;

	/** Every value, in order */
	values(): Value[] {
		return Array.from({ length: this.length }, (_, index) => this.value(index)!);
	}

	/** How many items the value at `index` has, 0 if it isn't an array */
	lengthAt(index: number): number {
		const value = this.value(index);
		return Array.isArray(value) ? value.length : 0;
	}

	/** Store `value` as the sample at `index`, moving the samples at and after it up one */
	protected abstract insertValue(index: number, value: Value): void;

	/** Remove the first `count` values */
	protected abstract removeValues(count: number): void;

	/** A copy, without the room kept for more samples */
	abstract copy(): Samples;

	/** The samples to send without copying them, see `transferables()`. They can't be used once they're sent. */
	abstract toTransfer(): SamplesTransfer;

	/** Remove every sample */
	clear(): void {
		this.removeValues(this.length);
		this.timestamps = new Float64Array(16);
		this.length = 0;
		this.rewrites++;
	}

	/** Add a sample, keeping samples sorted by time */
	push(timestamp: number, value: Value): void {
		const { length } = this;
		this.timestamps = grow(this.timestamps, length + 1);

		if (length === 0 || timestamp >= this.timestamps[length - 1]!) {
			this.timestamps[length] = timestamp;
			this.insertValue(length, value);
			this.length++;
			return;
		}

		// Rare: a sample arrived out of order, insert it after any samples with the same timestamp
		const index = this.indexAtOrBefore(timestamp) + 1;
		this.timestamps.copyWithin(index + 1, index, length);
		this.timestamps[index] = timestamp;
		this.insertValue(index, value);
		this.length++;
		this.rewrites++;
	}

	/** Index of the latest sample at or before `time`, or -1 if there is none */
	indexAtOrBefore(time: number): number {
		if (this.length > 0 && time >= this.timestamps[this.length - 1]!) {
			return this.length - 1;
		}
		return lastAtOrBefore(this.timestamps, this.length, time);
	}

	/** Index of the earliest sample at or after `time`, or `length` if there is none */
	indexAtOrAfter(time: number): number {
		let low = 0;
		let high = this.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (this.timestamps[middle]! < time) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		return low;
	}

	/** The latest value at or before `time`, or `undefined` if there is none */
	valueAt(time: number): Value | undefined {
		return this.value(this.indexAtOrBefore(time));
	}

	/**
	 * Remove samples that aren't needed for values at or after `time`. The latest sample is always kept.
	 * Returns how many samples were removed.
	 */
	trimBefore(time: number): number {
		const count = this.indexAtOrBefore(time);
		if (count <= 0) {
			return 0;
		}
		// Full arrays from indexed frames can share their timestamps with other entries.
		if (this.timestamps.length === this.length) {
			this.timestamps = this.timestamps.slice(count);
		} else {
			this.timestamps.copyWithin(0, count, this.length);
		}
		this.removeValues(count);
		this.length -= count;
		this.rewrites++;
		return count;
	}

	protected has(index: number): boolean {
		return index >= 0 && index < this.length;
	}
}

/** Samples of any kind of value */
class ValueSamples extends Samples {
	protected stored: Value[];
	private encoded: EncodedStrings | undefined;

	constructor(timestamps = new Float64Array(16), values: Value[] = [], encoded?: EncodedStrings) {
		super(timestamps, encoded?.codes.length ?? values.length);
		this.encoded = encoded;
		this.stored = values;
	}

	value(index: number): Value | undefined {
		return this.encoded ? this.encoded.dictionary[this.encoded.codes[index]!] : this.stored[index];
	}

	override values(): Value[] {
		return this.encoded ? super.values() : this.stored.slice();
	}

	protected insertValue(index: number, value: Value): void {
		if (this.encoded) {
			this.stored = this.values();
			this.encoded = undefined;
		}
		if (index === this.stored.length) {
			this.stored.push(value);
		} else {
			this.stored.splice(index, 0, value);
		}
	}

	protected removeValues(count: number): void {
		if (this.encoded) {
			this.encoded.codes = this.encoded.codes.slice(count);
			return;
		}
		this.stored.splice(0, count);
	}

	copy(): Samples {
		return new ValueSamples(
			this.timestamps.slice(0, this.length),
			this.stored.slice(),
			this.encoded && { codes: this.encoded.codes.slice(), dictionary: this.encoded.dictionary },
		);
	}

	toTransfer(): SamplesTransfer {
		if (this.encoded) {
			return { timestamps: this.timestamps, length: this.length, ...this.encoded };
		}
		return { timestamps: this.timestamps, length: this.length, values: this.stored };
	}
}

/** Packed WPILOG structs. Data the user never looks at stays in its original binary form. */
class StructSamples extends ValueSamples {
	private structs: PackedStructs | undefined;
	private registry: StructRegistry | undefined;
	/** The last two values decoded, ex. the samples around the cursor while playback interpolates between them */
	private cached: { index: number; value: StructPayload | StructPayload[] }[] = [];

	constructor(timestamps: Float64Array<ArrayBuffer>, length: number, structs: PackedStructs, appended?: Value[]) {
		super(timestamps, appended);
		this.length = length;
		this.structs = structs;
	}

	override value(index: number): Value | undefined {
		if (!this.structs) {
			return super.value(index);
		}
		if (!this.has(index)) {
			return undefined;
		}
		const packed = this.structs.offsets.length - 1;
		if (index >= packed) {
			return this.stored[index - packed];
		}
		const cached = this.cached.find((item) => item.index === index);
		if (cached) {
			return cached.value;
		}
		const { bytes, offsets, name, schemas, array } = this.structs;
		if (!this.registry) {
			this.registry = new StructRegistry();
			for (const [type, schema] of schemas) {
				this.registry.register(type, schema);
			}
		}
		const value = array
			? this.registry.decodeArray(name, bytes.subarray(offsets[index], offsets[index + 1]))
			: this.registry.decode(name, bytes, offsets[index]);
		if (typeof value === 'string') {
			return undefined;
		}
		this.cached = [{ index, value }, ...this.cached.slice(0, 1)];
		return value;
	}

	override values(): Value[] {
		return this.structs ? Array.from({ length: this.length }, (_, index) => this.value(index)!) : super.values();
	}

	override lengthAt(index: number): number {
		const { structs } = this;
		if (!structs || index >= structs.offsets.length - 1) {
			return super.lengthAt(index);
		}
		return structs.array && this.has(index)
			? (structs.offsets[index + 1]! - structs.offsets[index]!) / structs.stride
			: 0;
	}

	// Keep restored history packed when the live connection starts appending values.
	protected override insertValue(index: number, value: Value): void {
		const packed = this.structs ? this.structs.offsets.length - 1 : 0;
		if (index >= packed) {
			super.insertValue(index - packed, value);
			return;
		}
		// An out-of-order update inside the packed history needs a writable array.
		this.stored = this.values();
		this.structs = undefined;
		this.registry = undefined;
		this.cached = [];
		super.insertValue(index, value);
	}

	protected override removeValues(count: number): void {
		const { structs } = this;
		if (!structs) {
			super.removeValues(count);
			return;
		}
		this.cached = [];
		const packed = structs.offsets.length - 1;
		if (count >= packed) {
			this.structs = undefined;
			this.registry = undefined;
			super.removeValues(count - packed);
			return;
		}
		const start = structs.offsets[count]!;
		structs.bytes = structs.bytes.slice(start);
		structs.offsets = structs.offsets.slice(count);
		for (let i = 0; i < structs.offsets.length; i++) {
			structs.offsets[i] = structs.offsets[i]! - start;
		}
	}

	override copy(): Samples {
		const { structs, timestamps, length } = this;
		return structs
			? new StructSamples(
					timestamps.slice(0, length),
					length,
					{
						...structs,
						bytes: structs.bytes.slice(),
						offsets: structs.offsets.slice(),
					},
					this.stored.slice(),
				)
			: super.copy();
	}

	override toTransfer(): SamplesTransfer {
		const { timestamps, length, structs } = this;
		return structs ? { timestamps, length, structs, appended: this.stored } : super.toTransfer();
	}
}

/** Samples of numbers, kept in a typed array */
export class NumberSamples extends Samples {
	private data: Float64Array<ArrayBuffer>;
	/** First sample of each run when consecutive equal numbers share a value. */
	changes: Uint32Array<ArrayBuffer> | undefined;
	private run = 0;

	constructor(
		timestamps = new Float64Array(16),
		numbers = new Float64Array(16),
		length = 0,
		changes?: Uint32Array<ArrayBuffer>,
	) {
		super(timestamps, length);
		this.data = numbers;
		this.changes = changes;
	}

	/** Formulas and edits need one number per timestamp. */
	get numbers(): Float64Array<ArrayBuffer> {
		if (this.changes) {
			const expanded = new Float64Array(this.length);
			for (let i = 0; i < this.changes.length; i++) {
				expanded.fill(this.data[i]!, this.changes[i], this.changes[i + 1]);
			}
			this.data = expanded;
			this.changes = undefined;
		}
		return this.data;
	}

	private runAt(index: number): number {
		const changes = this.changes!;
		if (index >= changes[this.run]! && (this.run + 1 === changes.length || index < changes[this.run + 1]!)) {
			return this.run;
		}
		if (index === changes[this.run + 1]) {
			this.run++;
			return this.run;
		}
		this.run = lastAtOrBefore(changes, changes.length, index);
		return this.run;
	}

	/** First sample after the run containing index, or the end of the series. */
	nextChange(index: number): number {
		return this.changes?.[this.runAt(index) + 1] ?? this.length;
	}

	value(index: number): number | undefined {
		return this.has(index) ? this.data[this.changes ? this.runAt(index) : index] : undefined;
	}

	protected insertValue(index: number, value: Value): void {
		this.data = grow(this.numbers, this.length + 1);
		// Almost always added at the end, from a log
		if (index < this.length) {
			this.data.copyWithin(index + 1, index, this.length);
		}
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Samples are made for their entry's kind, see `createSamples()`
		this.data[index] = value as number;
	}

	protected removeValues(count: number): void {
		this.numbers.copyWithin(0, count, this.length);
	}

	copy(): Samples {
		return new NumberSamples(
			this.timestamps.slice(0, this.length),
			this.data.slice(0, this.length),
			this.length,
			this.changes?.slice(),
		);
	}

	toTransfer(): SamplesTransfer {
		return {
			timestamps: this.timestamps,
			length: this.length,
			numbers: this.data,
			...(this.changes && { changes: this.changes }),
		};
	}
}

/**
 * Samples of arrays of numbers, kept in one typed array of every array's items. Arrays are only made when a value is
 * read, see `value()`, so an entry nobody looks at never makes them.
 */
export class NumberArraySamples extends Samples {
	private items: Float64Array<ArrayBuffer>;
	/** Where each sample's items start in `items`, and where the last one's end */
	private offsets: Uint32Array<ArrayBuffer>;
	// The latest value read, so reading it again gives the same array
	private cached: { index: number; rewrites: number; value: number[] } | undefined;

	constructor(
		timestamps = new Float64Array(16),
		items = new Float64Array(16),
		offsets = new Uint32Array(17),
		length = 0,
	) {
		super(timestamps, length);
		this.items = items;
		this.offsets = offsets;
	}

	value(index: number): number[] | undefined {
		if (!this.has(index)) {
			return undefined;
		}
		const { cached } = this;
		if (cached?.index === index && cached.rewrites === this.rewrites) {
			return cached.value;
		}
		const value = Array.from(this.items.subarray(this.offsets[index], this.offsets[index + 1]));
		this.cached = { index, rewrites: this.rewrites, value };
		return value;
	}

	/** How many items the array at `index` has, without making it, since making every array takes about as long as loading the log */
	override lengthAt(index: number): number {
		return this.offsets[index + 1]! - this.offsets[index]!;
	}

	/** Item `item` of the array at `index`, or `undefined` past its end, without making the array */
	itemAt(index: number, item: number): number | undefined {
		return item >= 0 && item < this.lengthAt(index) ? this.items[this.offsets[index]! + item] : undefined;
	}

	protected insertValue(index: number, value: Value): void {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Samples are made for their entry's kind, see `createSamples()`
		const array = value as readonly number[];
		const { length, offsets } = this;
		const start = offsets[index]!;
		const end = offsets[length]!;
		this.items = grow(this.items, end + array.length);
		this.offsets = grow(offsets, length + 2);
		// Almost always added at the end, from a log
		if (start < end) {
			this.items.copyWithin(start + array.length, start, end);
		}
		this.items.set(array, start);
		for (let next = length + 1; next > index; next--) {
			this.offsets[next] = this.offsets[next - 1]! + array.length;
		}
	}

	protected removeValues(count: number): void {
		const { length, offsets } = this;
		const start = offsets[count]!;
		this.items.copyWithin(0, start, offsets[length]);
		for (let index = 0; index <= length - count; index++) {
			offsets[index] = offsets[index + count]! - start;
		}
	}

	copy(): Samples {
		const { length } = this;
		return new NumberArraySamples(
			this.timestamps.slice(0, length),
			this.items.slice(0, this.offsets[length]),
			this.offsets.slice(0, length + 1),
			length,
		);
	}

	toTransfer(): SamplesTransfer {
		return { timestamps: this.timestamps, length: this.length, items: this.items, offsets: this.offsets };
	}
}

/** Empty samples for an entry of `kind`, see `Samples` */
export function createSamples(kind: EntryKind): Samples {
	switch (kind) {
		case 'number':
			return new NumberSamples();
		case 'number[]':
			return new NumberArraySamples();
		default:
			return new ValueSamples();
	}
}

/** Samples another window or a worker sent, see `Samples.toTransfer()` */
export function fromTransfer(transfer: SamplesTransfer): Samples {
	const { timestamps, length } = transfer;
	if ('numbers' in transfer) {
		return new NumberSamples(timestamps, transfer.numbers, length, transfer.changes);
	}
	if ('codes' in transfer) {
		return new ValueSamples(timestamps, [], { codes: transfer.codes, dictionary: transfer.dictionary });
	}
	if ('items' in transfer) {
		return new NumberArraySamples(timestamps, transfer.items, transfer.offsets, length);
	}
	if ('structs' in transfer) {
		return new StructSamples(timestamps, length, transfer.structs, transfer.appended);
	}
	return new ValueSamples(timestamps, transfer.values);
}

/** The buffers of samples to transfer instead of copying, see `Samples.toTransfer()` */
export function transferables(transfer: SamplesTransfer): ArrayBuffer[] {
	if ('numbers' in transfer) {
		const buffers = [transfer.timestamps.buffer, transfer.numbers.buffer];
		if (transfer.changes) {
			buffers.push(transfer.changes.buffer);
		}
		return buffers;
	}
	if ('codes' in transfer) {
		return [transfer.timestamps.buffer, transfer.codes.buffer];
	}
	if ('items' in transfer) {
		return [transfer.timestamps.buffer, transfer.items.buffer, transfer.offsets.buffer];
	}
	if ('structs' in transfer) {
		return [transfer.timestamps.buffer, transfer.structs.bytes.buffer, transfer.structs.offsets.buffer];
	}
	return [transfer.timestamps.buffer];
}

/**
 * Remove at least `count` of the oldest samples across all of `samples`, keeping the latest sample of each.
 * Removes fewer if there aren't enough. Returns how many samples were removed.
 */
export function trimOldest(samples: readonly Samples[], count: number): number {
	const cutoff = historyCutoff(samples, count);
	return samples.reduce((total, item) => total + item.trimBefore(cutoff), 0);
}

/** Earliest time that drops the requested number of samples, keeping a value at the cutoff for each entry. */
export function historyCutoff(samples: readonly Pick<Samples, 'timestamps' | 'length'>[], count: number): number {
	const removableBefore = (time: number) =>
		samples.reduce((total, item) => total + Math.max(0, lastAtOrBefore(item.timestamps, item.length, time)), 0);

	// Binary search for the earliest cutoff time that removes enough samples
	let low = Infinity;
	let high = -Infinity;
	for (const item of samples) {
		if (item.length > 0) {
			low = Math.min(low, item.timestamps[0]!);
			high = Math.max(high, item.timestamps[item.length - 1]!);
		}
	}
	for (let i = 0; i < 64 && low < high; i++) {
		const middle = (low + high) / 2;
		if (removableBefore(middle) >= count) {
			high = middle;
		} else {
			low = middle;
		}
	}

	return high;
}
