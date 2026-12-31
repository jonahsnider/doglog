// oxlint-disable max-lines -- Reading a log and sending its entries in order share the messages the worker posts
import type { LogVideo } from '@/data/log-video';
// Parses log files off the main thread so the UI stays responsive while large logs load
import type { RecordingDetails } from '../../../packages/extension-sdk/src/parser';
import type { StructDeclaration } from 'wpilib-struct';
import { decompress, decompressStream } from '@/data/decompress';
import { addEmbeddedLogs } from '@/data/embedded-logs';
import { fetchLog, hootHeaderSize } from '@/data/fetch-log';
import { builtinParsers } from '@/data/builtin-parsers';
import type { LogReader } from '@/data/log-reader';
import type { OpenLogUrlError } from '@/data/open-log-url';
import { logIndexer, type ParsedLog } from '@/data/parse-log';
import { recordedGaps, type RestoredRecording, toLiveTimes } from '@/data/read-recording';
import { withoutNtPrefix } from '@doglog/dashboards/data/entry-names';
import { maxLiveSamples, embeddedLogFormat, type SamplesTransfer, transferables } from '@/data/samples';
import { StreamingLogParser } from '@/data/stream-log';
import { readParser, type ParserRequest } from './parser-port';
import { isCompressedLog } from '@/data/compressed-log';
import { identifyBytes, identifyFile, identifyStream, RecordingHasher } from '@/data/recording-id';

/** A live session read back from its recording, with what's needed to continue writing it */
export type RestoredLog = RestoredRecording & {
	/** Bytes of the file that were read, anything after them is damaged */
	length: number;
	openEntryIds: number[];
};

/** Entries to send first, so widgets draw them while the rest are sent */
export type LogPriority = {
	/** Names of entries dashboards bind, without the prefix of topics a log recorded from NetworkTables */
	names: string[];
	/** Prefixes of entries Studio reads without a binding, ex. for the timeline */
	prefixes: string[];
};

/** Messages sent to the worker: a complete buffer/File, a URL to download, or a download streamed in from elsewhere */
export type LogWorkerRequest =
	| { kind: 'parser-formats'; suffixes: string[] }
	| (ParserRequest & { priority: LogPriority })
	| {
			kind: 'buffer';
			contents: File | ArrayBuffer;
			live: boolean;
			format: 'wpilog' | 'revlog';
			priority: LogPriority;
	  }
	| { kind: 'fetch'; url: string; priority: LogPriority }
	/** The main thread added the log, so the download can continue without slowing that down */
	| { kind: 'fetch-attached' }
	| { kind: 'prioritize'; names: string[] }
	| { kind: 'stream-start'; totalBytes: number | undefined; priority: LogPriority }
	| { kind: 'stream-chunk'; chunk: ArrayBuffer; downloadedBytes: number }
	| { kind: 'stream-end' }
	| { kind: 'stream-error'; message: string };

export type LogWorkerEntry = {
	name: string;
	entryType: string;
	/** The entry's latest metadata string */
	metadata: string;
	samples: SamplesTransfer;
	/** For an entry with a log embedded in it, the embedded log's file */
	embeddedLog: Uint8Array<ArrayBuffer> | undefined;
	video?: LogVideo;
	/** Whether Studio reads it without being asked, ex. a dashboard binds it, see `LogPriority` */
	priority: boolean;
};

/**
 * Messages posted by the worker, in order: `fetched` or `fetch-error` for a URL, `progress` while parsing/downloading,
 * then `schemas` and groups of `entries`. Indexed logs also send a `catalog` after the first group.
 * The worker ends with `error`, or with `done` and then `recording-id`, so hashing never delays showing the log.
 */
export type LogWorkerMessage =
	| { type: 'details'; details: RecordingDetails }
	| { type: 'embedded-parser'; file: File; port: MessagePort }
	| { type: 'warning'; message: string }
	| {
			type: 'fetched';
			fileName: string;
			totalBytes: number | undefined;
	  }
	| { type: 'fetch-error'; error: OpenLogUrlError }
	| {
			type: 'progress';
			/** Fraction parsed or downloaded from 0 to 1, or `undefined` when the total length is unknown */
			progress: number | undefined;
	  }
	| {
			type: 'schemas';
			/** Fields of the log's struct schemas by struct name */
			structSchemas: Map<string, StructDeclaration[]>;
			/** The log's time range so far, `done` has the final one */
			start: number | undefined;
			end: number | undefined;
	  }
	| { type: 'catalog'; bindings: string[]; entries: { name: string; type: string; metadata: string }[] }
	| { type: 'entries'; entries: LogWorkerEntry[] }
	| {
			type: 'done';
			start: number | undefined;
			end: number | undefined;
			/** Bytes in the log, once decompressed */
			size: number;
			/** Bytes at the end of the log that couldn't be read */
			unreadBytes: number;
			recovered: boolean;
			/** When a recorded live session was disconnected */
			gaps: { start: number; end: number }[];
			/** For a live session's recording, the session it recorded. Times are on Studio's clock. */
			restored: RestoredLog | undefined;
	  }
	/** The log's identity, `undefined` when it can't be identified by its contents */
	| { type: 'recording-id'; id: string | undefined }
	| { type: 'error'; message: string };

/** Whether a widget or Studio reads an entry, from its name, see `LogPriority` */
function priorityTest({ names, prefixes }: LogPriority): (name: string) => boolean {
	const bound = new Set(names);
	// Entries whose fields or items are bound, ex. `/Pose` for `/Pose/x`
	const parents = new Set(names.flatMap((name) => parentPaths(name)));
	return (name) => {
		const bare = withoutNtPrefix(name);
		// Bound, or in a bound group, ex. a Mechanism2d's
		return (
			bound.has(bare) ||
			parents.has(bare) ||
			parentPaths(bare).some((path) => bound.has(path)) ||
			prefixes.some((prefix) => bare.startsWith(prefix))
		);
	};
}

/** `/a` and `/a/b` for `/a/b/c` */
function parentPaths(name: string): string[] {
	const paths: string[] = [];
	for (let end = name.lastIndexOf('/'); end > 0; end = name.lastIndexOf('/', end - 1)) {
		paths.push(name.slice(0, end));
	}
	return paths;
}

/** A log whose entries are read as they're asked for, see `LogReader` */
type ReadingLog = Pick<LogReader, 'entries' | 'structSchemas' | 'timeRange' | 'read' | 'finish'> & {
	/** Unread entries already have a catalog and can be decoded in any order. */
	readonly canReprioritize?: boolean;
	/** No pending column needs buffers from entries already decoded. */
	readonly canTransferEarly?: boolean;
};

/** A log that was read all at once, ex. as it downloaded */
function readLog(parsed: ParsedLog): ReadingLog {
	return {
		entries: parsed.entries,
		structSchemas: parsed.structSchemas,
		timeRange: () => parsed,
		read: (include) => [...parsed.entries.keys()].filter((name) => include(name)),
		finish: () => parsed,
	};
}

/**
 * Send the time range, schemas, and the entries named `names`, the ones `isPriority` picks first. Their samples are
 * transferred with `transfer`, otherwise they're copied and can still be read.
 */
function postEntries(
	log: Pick<ReadingLog, 'entries' | 'structSchemas'>,
	names: string[],
	{ range, transfer }: { range: { start: number | undefined; end: number | undefined }; transfer: boolean },
	isPriority: (name: string) => boolean,
	embeddedLogs: ReadonlyMap<string, Uint8Array<ArrayBuffer>> = new Map(),
): void {
	postMessage({
		type: 'schemas',
		structSchemas: new Map(log.structSchemas),
		start: range.start,
		end: range.end,
	} satisfies LogWorkerMessage);

	const ordered = [...names.filter((name) => isPriority(name)), ...names.filter((name) => !isPriority(name))];
	// Send fields from a frame together. Transferring the same clock separately would detach it after the first field.
	const groups = new Map<Float64Array, LogWorkerEntry[]>();
	for (const name of ordered) {
		const { type, metadata, video, samples: entrySamples } = log.entries.get(name)!;
		const samples = entrySamples.toTransfer();
		const group = groups.get(samples.timestamps) ?? [];
		group.push({
			name,
			entryType: type,
			metadata,
			samples,
			embeddedLog: embeddedLogs.get(name),
			...(video && { video }),
			priority: isPriority(name),
		});
		groups.set(samples.timestamps, group);
	}
	// Bound message overhead while keeping fields that share a clock in the same transfer.
	let batch: LogWorkerEntry[] = [];
	const buffers = new Set<ArrayBuffer>();
	const send = () => {
		postMessage({ type: 'entries', entries: batch } satisfies LogWorkerMessage, { transfer: [...buffers] });
		batch = [];
		buffers.clear();
	};
	for (const entries of groups.values()) {
		for (const entry of entries) {
			batch.push(entry);
			if (transfer) {
				for (const buffer of transferables(entry.samples)) {
					buffers.add(buffer);
				}
			}
			if (entry.embeddedLog) {
				buffers.add(entry.embeddedLog.buffer);
			}
		}
		if (batch.length >= 64) {
			send();
		}
	}
	if (batch.length > 0) {
		send();
	}
}

// Each worker opens one log. Only the latest dashboard needs priority between batches.
let requested: string[] | undefined;

/** Finish eagerly, letting newly bound signals jump ahead of the remaining work. */
async function readBackground(log: ReadingLog, sent: Set<string>, priority: LogPriority): Promise<void> {
	const entries = [];
	for (const [name, entry] of log.entries) {
		if (!sent.has(name)) {
			entries.push({ name, type: entry.type, metadata: entry.metadata });
		}
	}
	if (entries.length === 0) {
		return;
	}
	postMessage({ type: 'catalog', entries, bindings: priority.names } satisfies LogWorkerMessage);

	// A posted task lets binding changes through without the timer clamp on repeated setTimeout calls.
	const { port1, port2 } = new MessageChannel();
	port1.start();
	const yieldTask = () =>
		new Promise<void>((resolve) => {
			port1.addEventListener('message', () => resolve(), { once: true });
			port2.postMessage(null);
		});
	const batchSize = Math.max(32, Math.ceil(entries.length / 32));
	let deadline = performance.now() + 8;
	for (let i = 0; i < entries.length; i += batchSize) {
		const batch = new Set(entries.slice(i, i + batchSize).map((entry) => entry.name));
		log.read((name) => batch.has(name), true);
		if (performance.now() < deadline) {
			continue;
		}
		// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each batch reads from the same mutable log
		await yieldTask(); // oxlint-disable-line no-await-in-loop
		if (requested) {
			const include = priorityTest({ names: requested, prefixes: [] });
			requested = undefined;
			// A signal may already be decoded but still waiting for the final transfer.
			const names = entries
				.filter(({ name, type }) => !sent.has(name) && embeddedLogFormat(type) === undefined && include(name))
				.map((entry) => entry.name);
			if (names.length > 0) {
				log.read(include, true);
				postEntries(log, names, { range: log.timeRange(), transfer: log.canTransferEarly ?? false }, include);
				for (const name of names) {
					sent.add(name);
				}
			}
		}
		deadline = performance.now() + 8;
	}
	port1.close();
	port2.close();
}

let suffixes: string[] = [];
async function postLog(
	log: ReadingLog,
	byteLength: number,
	live: boolean,
	priority: LogPriority,
	identify: () => Promise<string | undefined>,
	sent = new Set<string>(),
): Promise<void> {
	const isPriority = priorityTest(priority);
	// A live session's recording is sent once it's on Studio's clock, see `toLiveTimes()`
	if (!live) {
		const names = log.read((name) => !sent.has(name) && isPriority(name));
		postEntries(log, names, { range: log.timeRange(), transfer: log.canTransferEarly ?? false }, isPriority);
		for (const name of names) {
			sent.add(name);
		}
		if (log.canReprioritize === true) {
			await readBackground(log, sent, priority);
		}
	}
	const parsed = log.finish();
	// Embedded logs are read while the log's own entries are sent
	const embedding = addEmbeddedLogs(
		parsed,
		suffixes,
		(file, port) => {
			postMessage({ type: 'embedded-parser', file, port } satisfies LogWorkerMessage, { transfer: [port] });
		},
		(message) => postMessage({ type: 'warning', message } satisfies LogWorkerMessage),
	);
	const embeddedLogs = new Map(parsed.embeddedLogs.map(({ name, bytes }) => [name, bytes]));
	if (!live) {
		const names = [...parsed.entries.keys()].filter((name) => !sent.has(name) && !embeddedLogs.has(name));
		postEntries(parsed, names, { range: { start: parsed.start, end: parsed.end }, transfer: true }, isPriority);
		for (const name of names) {
			sent.add(name);
		}
	}
	await embedding;

	const { entries, recording, unreadBytes } = parsed;
	let { start, end } = parsed;
	let gaps: { start: number; end: number }[] = [];
	let restored: RestoredLog | undefined;
	if (recording !== undefined && end !== undefined && !live) {
		gaps = recordedGaps(recording, end);
	} else if (recording !== undefined && end !== undefined) {
		const session = toLiveTimes(entries.values(), recording, end);
		if (session) {
			restored = { ...session, length: byteLength - unreadBytes, openEntryIds: parsed.openEntryIds };
			({ start, gaps } = session);
			end = session.disconnectedAt;
		}
	}
	const rest = [...entries.keys()].filter((name) => !sent.has(name));
	postEntries(parsed, rest, { range: { start, end }, transfer: true }, isPriority, embeddedLogs);

	postMessage({
		type: 'done',
		start,
		end,
		size: byteLength,
		unreadBytes,
		recovered: parsed.recovered ?? false,
		gaps,
		restored,
	} satisfies LogWorkerMessage);
	const id = await identify().catch(() => undefined);
	postMessage({ type: 'recording-id', id } satisfies LogWorkerMessage);
	// Instead of the main thread terminating it, which takes a few milliseconds of the frame that adds the log's entries
	close();
}

/** Bytes to start with for a download of unknown length, grown as needed */
const unknownLengthCapacity = 16 * 1024 * 1024;

class StreamSession {
	/** The raw log's bytes so far, allocated up front when the download's length is known */
	private raw: Uint8Array<ArrayBuffer> | undefined;
	private streamParser: StreamingLogParser | undefined;
	private readonly totalBytes: number | undefined;
	private readonly priority: LogPriority;
	private readonly indexer: ReturnType<typeof logIndexer>;
	private mode: 'detect' | 'raw' | 'compressed' | 'revlog' = 'detect';
	private probe: Uint8Array = new Uint8Array(0);
	private decompressedBytes = 0;
	private percent = -1;
	private inputController: ReadableStreamDefaultController<Uint8Array> | undefined;
	private decodeDone: Promise<void> | undefined;
	private decodeError: string | undefined;
	private ended = false;
	private readonly hasher = new RecordingHasher();
	private readonly identify = () => this.hasher.finish();

	constructor(totalBytes: number | undefined, priority: LogPriority) {
		this.totalBytes = totalBytes;
		this.priority = priority;
		this.indexer = logIndexer(priorityTest(priority));
		postMessage({
			type: 'progress',
			progress: totalBytes !== undefined && totalBytes > 0 ? 0 : undefined,
		} satisfies LogWorkerMessage);
	}

	push(chunk: Uint8Array, downloadedBytes: number): void {
		if (this.ended) {
			return;
		}
		if (this.totalBytes !== undefined && this.totalBytes > 0) {
			const nextPercent = Math.min(100, Math.floor((downloadedBytes / this.totalBytes) * 100));
			if (nextPercent !== this.percent) {
				this.percent = nextPercent;
				postMessage({ type: 'progress', progress: nextPercent / 100 } satisfies LogWorkerMessage);
			}
		}

		if (this.mode === 'detect') {
			if (this.probe.length === 0) {
				this.probe = chunk;
			} else {
				const combined = new Uint8Array(this.probe.byteLength + chunk.byteLength);
				combined.set(this.probe);
				combined.set(chunk, this.probe.byteLength);
				this.probe = combined;
			}
			if (
				this.probe.byteLength <= hootHeaderSize &&
				!builtinParsers.wpilog.detect(this.probe) &&
				!builtinParsers.revlog.detect(this.probe)
			) {
				return;
			}
			const initial = this.probe;
			this.probe = new Uint8Array(0);
			if (isCompressedLog(initial)) {
				this.mode = 'compressed';
				this.startDecompression(initial);
			} else {
				this.mode = builtinParsers.revlog.detect(initial) ? 'revlog' : 'raw';
				this.raw = new Uint8Array(
					this.totalBytes !== undefined && this.totalBytes > 0 ? this.totalBytes : unknownLengthCapacity,
				);
				this.appendRaw(initial);
			}
			return;
		}

		if (this.mode === 'compressed') {
			this.inputController?.enqueue(chunk);
		} else {
			this.appendRaw(chunk);
		}
	}

	/** Copy a chunk into place as it arrives, so the log is in one buffer once the download ends */
	private appendRaw(chunk: Uint8Array): void {
		const end = this.decompressedBytes + chunk.byteLength;
		if (end > this.raw!.byteLength) {
			// More than the server said, or of unknown length
			const grown = new Uint8Array(Math.max(end, this.raw!.byteLength * 2));
			grown.set(this.raw!.subarray(0, this.decompressedBytes));
			this.raw = grown;
		}
		this.raw!.set(chunk, this.decompressedBytes);
		this.decompressedBytes = end;
		this.hasher.push(chunk);
		if (this.mode === 'revlog') {
			return;
		}
		try {
			this.indexer.scan(this.raw!.subarray(0, end));
		} catch {
			this.fail("It's damaged, and none of it could be read.");
		}
	}

	/** Index a browser file or the rest of a download as the bytes arrive. */
	async read(reader: ReadableStreamDefaultReader<Uint8Array> | undefined, initial: number): Promise<number> {
		let downloaded = initial;
		// oxlint-disable-next-line no-await-in-loop -- Chunks are read in order
		for (let step = await reader?.read(); step !== undefined && !step.done; step = await reader!.read()) {
			downloaded += step.value.byteLength;
			this.push(step.value, downloaded);
		}
		return downloaded;
	}

	private startDecompression(initial: Uint8Array): void {
		const parser = new StreamingLogParser();
		this.streamParser = parser;
		const input = new ReadableStream<Uint8Array>({
			start: (controller) => {
				this.inputController = controller;
				controller.enqueue(initial);
			},
		});
		this.decodeDone = decompressStream(input, initial)
			.pipeTo(
				new WritableStream({
					write: (value) => {
						if (value.byteLength > 0) {
							this.decompressedBytes += value.byteLength;
							this.hasher.push(value);
							parser.push(value);
						}
					},
				}),
			)
			.catch((error: unknown) => {
				// Keep what was decompressed before an error, like a log cut off when the robot lost power
				this.decodeError = error instanceof Error ? error.message : 'Decompression failed.';
			});
	}

	async finish(): Promise<void> {
		if (this.ended) {
			return;
		}
		this.ended = true;
		try {
			if (this.mode === 'compressed') {
				this.inputController?.close();
				await this.decodeDone;
				if (this.decompressedBytes === 0 && this.decodeError !== undefined) {
					throw new Error(`Couldn't decompress it: ${this.decodeError}`);
				}
				await postLog(
					readLog(this.streamParser!.finish()),
					this.decompressedBytes,
					false,
					this.priority,
					this.identify,
				);
			} else if (this.mode === 'revlog') {
				const log = new builtinParsers.revlog.Reader(this.raw!.subarray(0, this.decompressedBytes), (progress) => {
					postMessage({ type: 'progress', progress } satisfies LogWorkerMessage);
				});
				await postLog(log, this.decompressedBytes, false, this.priority, this.identify);
			} else {
				await postLog(
					new builtinParsers.wpilog.Reader(this.indexer),
					this.decompressedBytes,
					false,
					this.priority,
					this.identify,
				);
			}
		} catch (error) {
			postMessage({
				type: 'error',
				message: error instanceof Error ? error.message : String(error),
			} satisfies LogWorkerMessage);
		}
	}

	fail(message: string): void {
		if (this.ended) {
			return;
		}
		this.ended = true;
		try {
			this.inputController?.error(new Error(message));
		} catch {
			// Ignore if already closed
		}
		postMessage({ type: 'error', message } satisfies LogWorkerMessage);
	}
}

let activeStream: StreamSession | undefined;

/** Continues a download once the main thread added its log, see `fetch-attached` */
let resumeDownload: (() => void) | undefined;

/** Download a log into a stream session, the main thread adds it once it's told the log's name */
async function downloadLog(url: string, priority: LogPriority): Promise<void> {
	const fetched = await fetchLog(url);
	if (!fetched.ok) {
		postMessage({ type: 'fetch-error', error: fetched.error } satisfies LogWorkerMessage);
		return;
	}
	const { fileName, totalBytes, initial, reader } = fetched.log;
	postMessage({ type: 'fetched', fileName, totalBytes } satisfies LogWorkerMessage);
	await new Promise<void>((resolve) => {
		resumeDownload = resolve;
	});
	const session = new StreamSession(totalBytes, priority);
	let downloaded = initial.byteLength;
	try {
		session.push(initial, downloaded);
		downloaded = await session.read(reader, downloaded);
	} catch (caught) {
		session.fail(`Download failed: ${caught instanceof Error ? caught.message : String(caught)}`);
		return;
	}
	if (totalBytes !== undefined && downloaded < totalBytes) {
		session.fail('Download ended early (connection interrupted).');
		return;
	}
	await session.finish();
}

/** Identify a recording an extension's parser reads */
function identifyInput(contents: ParserRequest['contents']) {
	if (contents instanceof File) {
		const id = identifyFile(contents);
		id.catch(() => {});
		return { contents, identify: () => id };
	}
	const { stream, id } = identifyStream(contents);
	return { contents: stream, identify: id };
}

async function handleRequest(request: LogWorkerRequest): Promise<void> {
	switch (request.kind) {
		case 'parser-formats':
			suffixes = request.suffixes;
			return;
		case 'parser': {
			try {
				const priority = priorityTest(request.priority);
				const sent = new Set<string>();
				const { contents, identify } = identifyInput(request.contents);
				const parsed = await readParser(
					{ ...request, contents },
					priority,
					(progress) => postMessage({ type: 'progress', progress } satisfies LogWorkerMessage),
					(message) => postMessage({ type: 'warning', message } satisfies LogWorkerMessage),
					(log) => {
						const names = [...log.entries.keys()];
						postEntries(log, names, { range: log, transfer: false }, priority);
						for (const name of names) {
							sent.add(name);
						}
					},
					undefined,
					(details) => postMessage({ type: 'details', details } satisfies LogWorkerMessage),
				);
				await postLog(
					readLog(parsed),
					request.contents instanceof File ? request.contents.size : 0,
					false,
					request.priority,
					identify,
					sent,
				);
			} catch (error) {
				postMessage({
					type: 'error',
					message: error instanceof Error ? error.message : String(error),
				} satisfies LogWorkerMessage);
			}
			return;
		}
		case 'buffer': {
			try {
				if (request.format === 'wpilog' && !request.live && request.contents instanceof File) {
					const session = new StreamSession(request.contents.size, request.priority);
					await session.read(request.contents.stream().getReader(), 0);
					await session.finish();
					return;
				}
				const input = new Uint8Array(
					request.contents instanceof File ? await request.contents.arrayBuffer() : request.contents,
				);
				const bytes = request.format === 'wpilog' && isCompressedLog(input) ? await decompress(input) : input;
				const onProgress = (progress: number) => {
					postMessage({ type: 'progress', progress } satisfies LogWorkerMessage);
				};
				// Hashed while the log is read. A live session's recording is still being written.
				const id = request.live ? Promise.resolve(undefined) : identifyBytes(bytes);
				// Handled once the log is sent, or never when it can't be read
				id.catch(() => {});
				let log: ReadingLog;
				if (request.format !== 'wpilog') {
					log = new builtinParsers.revlog.Reader(bytes, onProgress);
				} else if (request.live) {
					const reader = new builtinParsers.wpilog.Reader(bytes, onProgress);
					reader.limitLiveHistory(maxLiveSamples);
					log = reader;
				} else {
					const indexer = logIndexer(priorityTest(request.priority));
					indexer.scan(bytes);
					log = new builtinParsers.wpilog.Reader(indexer, onProgress);
				}
				await postLog(log, bytes.byteLength, request.live, request.priority, () => id);
			} catch (error) {
				postMessage({
					type: 'error',
					message: error instanceof Error ? error.message : String(error),
				} satisfies LogWorkerMessage);
			}
			return;
		}
		case 'fetch':
			await downloadLog(request.url, request.priority);
			return;
		case 'prioritize':
			requested = request.names;
			return;
		case 'fetch-attached':
			resumeDownload?.();
			return;
		case 'stream-start':
			activeStream = new StreamSession(request.totalBytes, request.priority);
			return;
		case 'stream-chunk':
			activeStream?.push(new Uint8Array(request.chunk), request.downloadedBytes);
			return;
		case 'stream-end':
			await activeStream?.finish();
			activeStream = undefined;
			return;
		case 'stream-error':
			activeStream?.fail(request.message);
			activeStream = undefined;
	}
}

addEventListener('message', (event: MessageEvent<LogWorkerRequest>) => {
	void handleRequest(event.data);
});
