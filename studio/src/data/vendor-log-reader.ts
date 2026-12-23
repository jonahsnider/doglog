import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { registerRevlogColumns, type RevColumn } from '@/data/revlog-columns';
import type { OnRecord, ParsedLog } from '@/data/parse-log';
import {
	createSamples,
	isSchemaEntry,
	isStudioEntry,
	normalizeEntryName,
	NumberSamples,
	type Samples,
} from '@/data/samples';

/** Store only changes if that saves at least half the space. Every timestamp remains addressable. */
export function packNumbers(timestamps: Float64Array<ArrayBuffer>, numbers: Float64Array<ArrayBuffer>): NumberSamples {
	const length = numbers.length;
	let count = 1;
	for (let i = 1; i < length; i++) {
		if (!Object.is(numbers[i], numbers[i - 1])) {
			count++;
		}
		if (count * 3 > length) {
			break;
		}
	}
	if (count * 3 > length) {
		return new NumberSamples(timestamps, numbers, length);
	}
	const changes = new Uint32Array(count);
	const values = new Float64Array(count);
	values[0] = numbers[0]!;
	let run = 0;
	for (let i = 1; i < length; i++) {
		if (!Object.is(numbers[i], numbers[i - 1])) {
			changes[++run] = i;
			values[run] = numbers[i]!;
		}
	}
	return new NumberSamples(timestamps, values, length, changes);
}

function readColumn(column: RevColumn): Samples {
	const { timestamps } = column;
	const data = column.read();
	if (data instanceof Float64Array) {
		return packNumbers(timestamps, data);
	}
	const samples = createSamples(getEntryKind(column.type));
	for (let i = 0; i < timestamps.length; i++) {
		samples.push(timestamps[i]!, data[i]!);
	}
	return samples;
}

/** A signal can be present in both short and long frames. Merge in file order so ties and type changes match the log. */
function mergeColumns(columns: RevColumn[]) {
	const sources = columns.map((column) => ({ column, values: column.read(), index: 0 }));
	let type = '';
	let metadata: RevColumn['metadata'];
	let samples = createSamples('number');
	for (;;) {
		let next: (typeof sources)[number] | undefined;
		let end = Infinity;
		for (const source of sources) {
			const offset = source.column.ends[source.index];
			if (offset !== undefined && offset < end) {
				end = offset;
				next = source;
			}
		}
		if (!next) {
			return { type, metadata, samples };
		}
		const { column, values } = next;
		if (type !== column.type) {
			type = column.type;
			metadata = column.metadata;
			samples = createSamples(getEntryKind(type));
		}
		const i = next.index++;
		const value = values[i];
		samples.push(column.timestamps[i]!, value!);
	}
}

/** Index frames once so dashboard entries can be sent before decoding unrelated fields. */
export class VendorLogReader {
	// Pending columns share clocks. Finish them together so background reads can transfer each clock once.
	readonly canTransferEarly = false;
	readonly canReprioritize = false;
	readonly entries: ParsedLog['entries'] = new Map();
	readonly structSchemas: ParsedLog['structSchemas'] = new Map();
	private readonly pending = new Map<string, RevColumn[]>();
	private readonly unordered = new Set<Float64Array>();
	private readonly unreadBytes: number;
	private start = Infinity;
	private end = -Infinity;

	constructor(bytes: Uint8Array, onProgress: (progress: number) => void, onRecord?: OnRecord) {
		const seen = new Set<Float64Array>();
		const bytesRead = registerRevlogColumns(bytes, {
			setProgress: onProgress,
			registerColumn: (column) => {
				const name = normalizeEntryName(column.name);
				if (isSchemaEntry(name) || isStudioEntry(name)) {
					return;
				}
				const group = this.pending.get(name);
				if (group) {
					group.push(column);
				} else {
					this.pending.set(name, [column]);
				}
				const { timestamps, ends } = column;
				if (seen.has(timestamps)) {
					return;
				}
				seen.add(timestamps);
				const firmware = name.endsWith('/FIRMWARE');
				for (let i = 0; i < timestamps.length; i++) {
					const time = timestamps[i]!;
					// Untimed firmware tables use zero. Including them would extend playback back to boot.
					if (firmware && time === 0) {
						continue;
					}
					this.start = Math.min(this.start, time);
					this.end = Math.max(this.end, time);
					if (i > 0 && time < timestamps[i - 1]!) {
						this.unordered.add(timestamps);
					}
					onRecord?.(ends[i]!, time);
				}
			},
		});
		this.unreadBytes = bytes.length - bytesRead;
		if (this.start === Infinity) {
			throw new Error('No supported signals could be read from this REV log.');
		}
	}

	timeRange() {
		return { start: this.start, end: this.end };
	}

	read(include: (name: string) => boolean): string[] {
		const names: string[] = [];
		for (const [name, columns] of this.pending) {
			if (!include(name)) {
				continue;
			}
			const first = columns[0]!;
			const { type, metadata, samples } =
				columns.length === 1 && !this.unordered.has(first.timestamps)
					? { type: first.type, metadata: first.metadata, samples: readColumn(first) }
					: mergeColumns(columns);
			this.entries.set(name, { type, metadata: metadata ? JSON.stringify(metadata) : '', samples });
			this.pending.delete(name);
			names.push(name);
		}
		return names;
	}

	finish(): ParsedLog {
		this.read(() => true);
		return {
			entries: this.entries,
			structSchemas: this.structSchemas,
			...this.timeRange(),
			unreadBytes: this.unreadBytes,
			recording: undefined,
			openEntryIds: [],
			embeddedLogs: [],
		};
	}
}
