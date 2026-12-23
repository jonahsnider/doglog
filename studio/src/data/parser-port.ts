import * as z from 'zod';
import type { RecordingDetails } from '../../../packages/extension-sdk/src/parser';
import { ParserOutput } from './parser-output';
import { normalizeEntryName } from './samples';
import type { ParsedLog, OnRecord } from './parse-log';

const recordingDetails = z.strictObject({
	start: z.iso.datetime({ offset: true }).max(40).optional(),
	duration: z.number().nonnegative().optional(),
	team: z.int().positive().optional(),
	event: z.string().trim().min(1).max(200).optional(),
	match: z.string().trim().min(1).max(200).optional(),
	auto: z.boolean().optional(),
	teleop: z.boolean().optional(),
});

// Count expanded data, including aliased subtrees and the entire backing store of each view.
function checkSize(value: unknown, budget = 4 * 1024 * 1024, depth = 0): number {
	let remaining = budget - 16;
	if (typeof value === 'string') {
		remaining -= value.length * 2;
	}
	if (ArrayBuffer.isView(value)) {
		remaining -= value.buffer.byteLength;
	}
	if (remaining < 0 || depth > 64) {
		throw new Error('Parser output exceeds the message limit.');
	}
	if (typeof value === 'object' && value !== null && !ArrayBuffer.isView(value)) {
		if (Array.isArray(value)) {
			if (value.length * 16 > remaining) {
				throw new Error('Parser array exceeds the message limit.');
			}
			for (const item of value) {
				remaining = checkSize(item, remaining, depth + 1);
			}
		} else {
			if (Object.getPrototypeOf(value) !== Object.prototype) {
				throw new Error('Invalid parser data.');
			}
			for (const [key, item] of Object.entries(value)) {
				remaining = checkSize(item, remaining - key.length * 2, depth + 1);
			}
		}
	}
	return remaining;
}

const buffers = [Float64Array, Float32Array, Int32Array, Uint8Array, Uint16Array, Uint32Array] as const;
type Part = InstanceType<(typeof buffers)[number]> | unknown[];

function join(parts: Part[]) {
	const first = parts[0];
	if (Array.isArray(first)) {
		return parts.flat();
	}
	for (const Type of buffers) {
		if (!(first instanceof Type)) {
			continue;
		}
		const result = new Type(parts.reduce((length, part) => length + part.length, 0));
		let offset = 0;
		for (const part of parts) {
			if (!(part instanceof Type)) {
				throw new TypeError('Inconsistent column buffers.');
			}
			result.set(part, offset);
			offset += part.length;
		}
		return result;
	}
	throw new Error('Invalid column buffers.');
}

function isPart(value: unknown): value is Part {
	return (
		Array.isArray(value) ||
		(ArrayBuffer.isView(value) && value.buffer instanceof ArrayBuffer && buffers.some((Type) => value instanceof Type))
	);
}

function assemble(batch: object, parts: Map<string, Part[]>) {
	for (const [field, chunks] of parts) {
		const target = field === 'codes' && 'values' in batch ? batch.values : batch;
		if (target === null || typeof target !== 'object' || Reflect.get(target, field) !== undefined) {
			throw new Error('Invalid column chunk target.');
		}
		Reflect.set(target, field, join(chunks));
	}
}

export type ParserRequest = {
	kind: 'parser';
	port: MessagePort;
	name: string;
	contents: File | ReadableStream<Uint8Array<ArrayBuffer>>;
};

export function readParser(
	{ port, name, contents }: ParserRequest,
	priority: (name: string) => boolean,
	progress: (value: number) => void,
	warn: (message: string) => void,
	early?: (log: ParsedLog) => void,
	onRecord?: OnRecord,
	details?: (details: RecordingDetails) => void,
) {
	return new Promise<ParsedLog>((resolve, reject) => {
		const output = new ParserOutput(name, onRecord);
		const clocks = new Map<number, unknown>();
		let indexed = false;
		const parts = new Map<string, Part[]>();
		let partCount = 0;
		let warnings = 0;
		let failures = 0;
		let updates = 0;
		let schemaCount = 0;
		let progressCount = 0;
		let names: unknown[] = [];
		let received = 0;
		let firstFailure: string | undefined;
		let order: number[] = [];
		let boundary = 0;
		let cursor = 0;

		let partial: ParsedLog | undefined;
		const next = () => {
			if (cursor === boundary && boundary > 0 && boundary < order.length && early && received > 0) {
				partial = output.finish();
				early(partial);

				received = 0;
			}
			if (cursor < order.length) {
				port.postMessage({ kind: 'read', index: order[cursor++] });
				return;
			}
			if (!received && !partial) {
				throw new Error(firstFailure ?? 'The parser returned no samples.');
			}
			const parsed = received ? output.finish() : partial!;
			if (partial && parsed !== partial) {
				for (const [path, entry] of partial.entries) {
					parsed.entries.set(path, entry);
				}
				parsed.start = Math.min(parsed.start ?? Infinity, partial.start ?? Infinity);
				parsed.end = Math.max(parsed.end ?? -Infinity, partial.end ?? -Infinity);
			}
			port.close();
			resolve(parsed);
		};
		port.addEventListener('messageerror', () => {
			port.close();
			reject(new Error('Could not read parser output.'));
		});
		port.addEventListener('message', ({ data }: MessageEvent<Record<string, unknown>>) => {
			try {
				checkSize(data, data['kind'] === 'details' ? 4096 : data['kind'] === 'schema' ? 65536 : undefined);
				const message =
					typeof data['message'] === 'string' ? data['message'].slice(0, 4096) : 'Invalid parser response.';
				switch (data['kind']) {
					case 'error':
						throw new Error(`${name}: ${message}`);
					case 'progress': {
						const fraction = data['fraction'];
						if (++progressCount > 101) {
							throw new Error('Too many progress updates.');
						}
						if (typeof fraction === 'number' && fraction >= 0 && fraction <= 1) {
							progress(fraction);
						}
						break;
					}
					case 'warning':
						if (++warnings > 100) {
							throw new Error('Too many parser warnings.');
						}
						warn(message);
						break;
					case 'details': {
						if (++updates > 100) {
							throw new Error('Too many recording updates.');
						}
						const parsed = recordingDetails.parse(data['details']);
						details?.(parsed);
						break;
					}
					case 'schema': {
						const key = data['name'],
							spec = data['specification'];
						if (indexed || ++schemaCount > 256 || typeof key !== 'string' || typeof spec !== 'string') {
							throw new Error('Invalid struct schema.');
						}
						output.registerStruct(key, spec);
						break;
					}
					case 'index': {
						const paths = data['names'];
						if (indexed || !Array.isArray(paths) || paths.length > 65536) {
							throw new Error('Invalid parser index.');
						}
						indexed = true;
						const other: number[] = [];
						for (const [index, path] of paths.entries()) {
							if (typeof path !== 'string' || path.length > 4096) {
								throw new TypeError('Invalid entry name.');
							}

							(priority(normalizeEntryName(path)) ? order : other).push(index);
						}
						names = paths;
						boundary = order.length;
						order = order.concat(other);
						next();
						break;
					}
					case 'part': {
						const field = data['field'];
						const values = data['values'];
						if (
							!cursor ||
							++partCount > 4096 ||
							typeof field !== 'string' ||
							!['timestamps', 'ends', 'values', 'codes'].includes(field) ||
							!isPart(values) ||
							values.length === 0 ||
							values.length > 65536
						) {
							throw new Error('Invalid column chunk.');
						}
						const chunks = parts.get(field) ?? [];
						if (
							chunks.length > 0 &&
							(chunks.at(-1)?.length !== 65536 || chunks[0]?.constructor !== values.constructor)
						) {
							throw new Error('Inconsistent column chunks.');
						}
						chunks.push(values);
						parts.set(field, chunks);
						port.postMessage({ kind: 'read', index: order[cursor - 1] });
						break;
					}
					case 'unreadable':
					case 'column': {
						if (!indexed || !cursor) {
							throw new Error('Unexpected column.');
						}
						if (data['kind'] === 'unreadable') {
							firstFailure ??= message;
							if (++failures <= 100) {
								warn(message);
							}
						} else {
							const clock = data['clock'];
							const batch = data['batch'];
							if (typeof clock !== 'number' || typeof batch !== 'object' || !batch || !('timestamps' in batch)) {
								throw new TypeError('Invalid column clock.');
							}
							if (
								!Number.isSafeInteger(clock) ||
								clock < 0 ||
								!('name' in batch) ||
								batch.name !== names[order[cursor - 1]!]
							) {
								throw new Error('Unexpected parser column.');
							}
							assemble(batch, parts);
							if (clocks.has(clock)) {
								batch.timestamps = clocks.get(clock);
							} else {
								clocks.set(clock, batch.timestamps);
							}
							output.add(batch);
							received++;
						}
						parts.clear();
						partCount = 0;
						next();
						break;
					}
					default:
						throw new Error('Unexpected parser message.');
				}
			} catch (error) {
				port.close();
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		});
		port.start();
		if (contents instanceof File) {
			port.postMessage({ kind: 'parse', file: contents });
		} else {
			port.postMessage({ kind: 'parse', stream: contents }, [contents]);
		}
	});
}
