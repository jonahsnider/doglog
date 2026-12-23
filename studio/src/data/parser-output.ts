// oxlint-disable max-lines -- Validate parser batches and assemble their shared clocks before publishing a log.
import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { parseStructSpecification } from 'wpilib-struct';
import { structFieldType } from '@/data/field-entry';
import type { ParsedLog, OnRecord } from '@/data/parse-log';
import {
	createSamples,
	fromTransfer,
	isSchemaEntry,
	isStudioEntry,
	normalizeEntryName,
	type Value,
} from '@/data/samples';

type Clock = { times: Float64Array<ArrayBuffer>; order?: Uint32Array<ArrayBuffer> };
type Batch = { clock: Clock; ends?: Float64Array; values: ArrayLike<Value> };
type Column = { type: string; metadata: string; batches: Batch[] };
type Schemas = ParsedLog['structSchemas'];

const geometry = new Map(
	Object.entries({
		Translation2d: 'double x;double y',
		Rotation2d: 'double value',
		Pose2d: 'Translation2d translation;Rotation2d rotation',
		Transform2d: 'Translation2d translation;Rotation2d rotation',
		Translation3d: 'double x;double y;double z',
		Quaternion: 'double w;double x;double y;double z',
		Rotation3d: 'Quaternion q',
		Pose3d: 'Translation3d translation;Rotation3d rotation',
		Transform3d: 'Translation3d translation;Rotation3d rotation',
		ChassisSpeeds: 'double vx;double vy;double omega',
		SwerveModuleState: 'double speed;Rotation2d angle',
		SwerveModulePosition: 'double distance;Rotation2d angle',
	}),
);

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

// Structured clones can contain cycles and shared subtrees that grow exponentially when serialized.
function validateTree(value: unknown, depth = 0, remaining = 1_000_000): number {
	if (remaining <= 0 || depth >= 64) {
		throw new Error('Reduce the size or nesting depth of this value.');
	}
	if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) {
		return remaining - 1;
	}
	if (!(Array.isArray(value) || record(value))) {
		throw new Error('Use plain JSON data.');
	}
	let budget = remaining - 1;
	for (const child of Array.isArray(value) ? value : Object.values(value)) {
		budget = validateTree(child, depth + 1, budget);
	}
	return budget;
}

function valid(value: unknown, type: string, schemas: Schemas): value is Value {
	if (type.endsWith('[]')) {
		if (!Array.isArray(value)) {
			return false;
		}
		const element = type.slice(0, -2);
		for (const item of value) {
			if (!valid(item, element, schemas)) {
				return false;
			}
		}
		return true;
	}
	switch (type) {
		case 'int':
		case 'int64':
			return Number.isSafeInteger(value);
		case 'double':
		case 'float':
			return Number.isFinite(value);
		case 'boolean':
		case 'string':
			return typeof value === type;
		case 'json':
			if (typeof value !== 'string') {
				return false;
			}
			JSON.parse(value);
			return true;
		default: {
			if (!record(value)) {
				return false;
			}
			const fields = type.startsWith('struct:') ? schemas.get(type.slice(7)) : undefined;
			return (
				!fields ||
				fields.every((field) => {
					const item = value[field.name];
					return (
						(field.arraySize === undefined ||
							field.value === 'char' ||
							(Array.isArray(item) && item.length === field.arraySize)) &&
						valid(item, structFieldType(field), schemas)
					);
				})
			);
		}
	}
}

function readValues(input: unknown, type: string, length: number, schemas: Schemas): ArrayLike<Value> {
	if (ArrayBuffer.isView(input) && !(input.buffer instanceof ArrayBuffer)) {
		throw new TypeError('Supply values in a private buffer.');
	}
	if (type === 'string' && record(input)) {
		const { codes, dictionary } = input;
		if (
			!(codes instanceof Uint8Array || codes instanceof Uint16Array || codes instanceof Uint32Array) ||
			!(codes.buffer instanceof ArrayBuffer) ||
			codes.length !== length ||
			!Array.isArray(dictionary)
		) {
			throw new Error('Supply a string dictionary and one unsigned code per timestamp.');
		}
		for (const text of dictionary) {
			if (typeof text !== 'string') {
				throw new TypeError('Dictionary entries must be strings.');
			}
		}
		return Array.from(codes, (code) => {
			if (code >= dictionary.length) {
				throw new Error(`Dictionary code ${code} is out of range.`);
			}
			return String(dictionary[code]);
		});
	}
	if (!(
		Array.isArray(input) ||
		(getEntryKind(type) === 'number' &&
			(input instanceof Float64Array || input instanceof Float32Array || input instanceof Int32Array))
	)) {
		throw new Error(`Supply an array of ${type} values.`);
	}
	if (input.length !== length) {
		throw new Error(`Received ${input.length} values for ${length} timestamps.`);
	}
	for (let i = 0; i < length; i++) {
		const item: unknown = input[i];
		if (type.startsWith('struct:') || type.startsWith('proto:')) {
			validateTree(item);
		}
		if (!valid(item, type, schemas)) {
			throw new Error(`Expected ${type} at sample ${i + 1}.`);
		}
	}
	return input;
}

function sortClock(times: Float64Array<ArrayBuffer>, ends?: Float64Array): Clock {
	const compare = (a: number, b: number) => times[a]! - times[b]! || (ends ? ends[a]! - ends[b]! : 0);
	for (let i = 1; i < times.length; i++) {
		if (compare(i - 1, i) > 0) {
			const order = Uint32Array.from(times, (_, index) => index).toSorted(compare);
			return { times: Float64Array.from(order, (index) => times[index]!), order };
		}
	}
	return { times };
}

function merge(batches: Batch[]): Batch {
	if (batches.length === 1) {
		return batches[0]!;
	}
	const length = batches.reduce((sum, batch) => sum + batch.clock.times.length, 0);
	const times = new Float64Array(length);
	const ends = batches.every((batch) => batch.ends) ? new Float64Array(length) : undefined;
	const values: Value[] = [];
	for (const batch of batches) {
		const { times: sorted, order } = batch.clock;
		times.set(sorted, values.length);
		for (let i = 0; i < sorted.length; i++) {
			const source = order?.[i] ?? i;
			if (ends) {
				ends[values.length] = batch.ends![source]!;
			}
			values.push(batch.values[source]!);
		}
	}
	return { clock: sortClock(times, ends), values };
}

function samplesFor({ type, batches }: Column) {
	const {
		clock: { times, order },
		values,
	} = merge(batches);
	const length = times.length;
	if (getEntryKind(type) === 'number') {
		const numbers = new Float64Array(length);
		for (let i = 0; i < length; i++) {
			numbers[i] = Number(values[order?.[i] ?? i]);
		}
		return fromTransfer({ timestamps: times, length, numbers });
	}
	const samples = createSamples(getEntryKind(type));
	for (let i = 0; i < length; i++) {
		samples.push(times[i]!, values[order?.[i] ?? i]!);
	}
	samples.timestamps = times;
	return samples;
}

export class ParserOutput {
	private readonly parserName: string;
	private readonly columns = new Map<string, Column>();
	private readonly schemas: Schemas = new Map();
	private readonly specifications = new Map<string, string>();
	private readonly clocks = new WeakMap<object, Map<number, Clock>>();

	private readonly onRecord: OnRecord | undefined;
	constructor(parserName: string, onRecord?: OnRecord) {
		this.onRecord = onRecord;
		this.parserName = parserName;
	}

	registerStruct(name: string, specification: string): void {
		try {
			if (typeof name !== 'string' || !/^\w+$/u.test(name) || typeof specification !== 'string') {
				throw new Error('Supply a struct name and a field specification.');
			}
			const fields = parseStructSpecification(specification);
			if (fields.length === 0 || new Set(fields.map((field) => field.name)).size !== fields.length) {
				throw new Error('Supply unique fields.');
			}
			const existing = this.specifications.get(name);
			const layout = geometry.get(name);
			if (
				(existing !== undefined && existing !== specification) ||
				(layout !== undefined && JSON.stringify(parseStructSpecification(layout)) !== JSON.stringify(fields))
			) {
				throw new Error('Use one field specification per struct.');
			}
			this.schemas.set(name, fields);
			try {
				this.checkSchema(name);
			} catch (error) {
				this.schemas.delete(name);
				throw error;
			}
			this.specifications.set(name, specification);
		} catch (error) {
			throw new Error(
				`${this.parserName} supplied an invalid struct ${typeof name === 'string' ? name : ''}. ${error instanceof Error ? error.message : ''}`,
				{ cause: error },
			);
		}
	}

	// Studio expands every nested field and fixed-size array, even for entries without samples.
	private checkSchema(name: string, depth = 0): number {
		if (depth >= 64) {
			throw new Error('Check for recursive or deeply nested structs.');
		}
		const layout = geometry.get(name);
		if (!this.schemas.has(name) && layout !== undefined) {
			this.schemas.set(name, parseStructSpecification(layout));
		}
		let size = 1;
		for (const field of this.schemas.get(name) ?? []) {
			if (field.arraySize !== undefined && (!Number.isSafeInteger(field.arraySize) || field.arraySize < 1)) {
				throw new Error('Supply a positive array size.');
			}
			size += (field.arraySize ?? 1) * this.checkSchema(field.value, depth + 1);
			if (size > 65536) {
				throw new Error('The struct expands to more than 65,536 fields.');
			}
		}
		return size;
	}

	private clock(input: unknown, unit: unknown = 's'): Clock {
		const scale = unit === 's' ? 1e6 : unit === 'ms' ? 1e3 : unit === 'us' ? 1 : unit === 'ns' ? 0.001 : undefined;
		if (!scale || !((input instanceof Float64Array && input.buffer instanceof ArrayBuffer) || Array.isArray(input))) {
			throw new Error('Supply timestamps in s, ms, us or ns.');
		}
		const byScale = this.clocks.get(input) ?? new Map<number, Clock>();
		const cached = byScale.get(scale);
		if (cached) {
			return cached;
		}
		const times = new Float64Array(input.length);
		for (let i = 0; i < input.length; i++) {
			const time: unknown = input[i];
			if (typeof time !== 'number' || !Number.isFinite(time * scale)) {
				throw new TypeError(`Invalid timestamp at sample ${i + 1}.`);
			}
			times[i] = time * scale;
		}
		const clock = sortClock(times);
		byScale.set(scale, clock);
		this.clocks.set(input, byScale);
		return clock;
	}

	add(input: unknown): void {
		if (!record(input) || typeof input['name'] !== 'string' || !input['name'].trim()) {
			throw new Error(`${this.parserName} must supply an entry name.`);
		}
		const name = normalizeEntryName(input['name']);
		try {
			if (!name.replaceAll('/', '').trim() || name.includes('\0') || isSchemaEntry(name) || isStudioEntry(name)) {
				throw new Error('Choose a nonempty, unreserved entry path.');
			}
			const { type, metadata, ends } = input;
			if (
				typeof type !== 'string' ||
				!/^(?:(?:boolean|double|float|int|int64|string|(?:struct|proto):[\w.]+)(?:\[\])?|json)$/u.test(type)
			) {
				throw new Error('Supply a supported entry type.');
			}
			const existing = this.columns.get(name);
			if (existing && existing.type !== type) {
				throw new Error(`Declared both ${existing.type} and ${type}.`);
			}
			if (metadata !== undefined && !record(metadata)) {
				throw new Error('Supply metadata as an object.');
			}
			if (metadata) {
				validateTree(metadata);
			}
			if (type.startsWith('struct:')) {
				this.checkSchema(type.slice(7).replace(/\[\]$/u, ''));
			}
			const clock = this.clock(input['timestamps'], input['timestampUnit']);
			if (ends !== undefined) {
				if (
					!(ends instanceof Float64Array) ||
					!(ends.buffer instanceof ArrayBuffer) ||
					ends.length !== clock.times.length
				) {
					throw new Error('Supply one record end per timestamp.');
				}
				for (let i = 0; i < ends.length; i++) {
					if (!Number.isSafeInteger(ends[i]) || ends[i]! <= (ends[i - 1] ?? 0)) {
						throw new Error('Record ends must be increasing positive byte offsets.');
					}
				}
			}
			if (this.onRecord && ends instanceof Float64Array) {
				for (let i = 0; i < ends.length; i++) {
					const index = clock.order?.[i] ?? i;
					this.onRecord(ends[index]!, clock.times[i]!);
				}
			}
			const values = readValues(input['values'], type, clock.times.length, this.schemas);
			const column = existing ?? { type, metadata: '', batches: [] };
			if (metadata) {
				column.metadata = JSON.stringify(metadata);
			}
			column.batches.push({ clock, values, ends });
			this.columns.set(name, column);
		} catch (error) {
			throw new Error(`${this.parserName} could not read ${name}. ${error instanceof Error ? error.message : ''}`, {
				cause: error,
			});
		}
	}

	/** Release published columns while retaining schemas and normalized clocks for background reads. */
	finish(): ParsedLog {
		const entries: ParsedLog['entries'] = new Map();
		let start = Infinity;
		let end = -Infinity;
		for (const [name, column] of this.columns) {
			const samples = samplesFor(column);
			entries.set(name, { type: column.type, metadata: column.metadata, samples });
			if (samples.length > 0) {
				start = Math.min(start, samples.timestamps[0]!);
				end = Math.max(end, samples.timestamps[samples.length - 1]!);
			}
		}
		this.columns.clear();
		return {
			entries,
			structSchemas: this.schemas,
			start: start === Infinity ? undefined : start,
			end: end === -Infinity ? undefined : end,
			unreadBytes: 0,
			recording: undefined,
			openEntryIds: [],
			embeddedLogs: [],
		};
	}
}
