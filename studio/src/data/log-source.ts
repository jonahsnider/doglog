import type { RecordingDetails } from '../../../packages/extension-sdk/src/parser';
import { parserExtensions } from '@/extensions/log-parsers';
import { startLogWorker } from '@/data/start-log-worker';
import { DataSet } from '@/data/data-set';
import { flushData, parseMetadata } from '@/data/data-store';
import { nameDevices } from '@/data/device-names';
import { followBindings, logPriority } from '@/data/log-priority';
import { hasWpilogMagic } from '@/data/fetch-log';
import type { LogWorkerEntry, LogWorkerMessage, LogWorkerRequest, RestoredLog } from '@/data/log-worker';
import type { OpenLogUrlError } from '@/data/open-log-url';
import { fromTransfer } from '@/data/samples';

export type LogInput = File | { name: string; contents: ArrayBuffer };

export const logFileExtension = /\.(wpilog(?:xz|(?: \(\d+\))?\.zst)?|hoot|revlog)$/iu;

/** Whether a file is a plain or compressed WPILOG file */
export async function isWpilog(contents: File | ArrayBuffer): Promise<boolean> {
	const header = new Uint8Array(
		contents instanceof File ? await contents.slice(0, 6).arrayBuffer() : contents.slice(0, 6),
	);
	return hasWpilogMagic(header);
}

/** The end of a log's file that couldn't be read */
export type UnreadEnd = {
	/** Percent of the file */
	percent: number;
	/** About how long it would have lasted (µs), at the rate the rest was logged */
	duration: number;
	/** When the readable part ends (µs since the log's start) */
	after: number;
};

export type LoadLogCallbacks = {
	onDetails?: (details: RecordingDetails) => void;
	onWarning?: (message: string) => void;
	/** Called with the fraction parsed/downloaded from 0 to 1, or `undefined` when indeterminate */
	onProgress: (progress: number | undefined) => void;
	/**
	 * `unread` is unset when the whole log was read, or all but a partial last record. `restored` is the live session a
	 * recording loaded with `live` recorded.
	 */
	onLoaded: (unread: UnreadEnd | undefined, restored: RestoredLog | undefined, recovered: boolean) => void;
	onError: (message: string) => void;
	/** Called around when the log is loaded with what identifies its contents, or `undefined` when nothing can */
	onRecordingId?: (id: string | undefined) => void;
};

export type LogStreamHandle = {
	push: (chunk: ArrayBuffer, downloadedBytes: number) => void;
	finish: () => void;
	fail: (message: string) => void;
	stop: () => void;
};

/** Add the entries `worker` reads to `data` */
export function attachLogWorker(
	data: DataSet,
	{ onProgress, onLoaded, onError, onWarning, onDetails, onRecordingId }: LoadLogCallbacks,
	worker = startLogWorker(),
): { worker: Worker; stop: () => void } {
	let stopped = false;
	let done = false;
	const controller = new AbortController();
	const selections = new Map<string, Promise<string | undefined>>();
	const suffixes = parserExtensions();
	if (suffixes.length > 0) {
		worker.postMessage({ kind: 'parser-formats', suffixes } satisfies LogWorkerRequest, []);
	}
	let unsubscribe: (() => void) | undefined;

	const stop = () => {
		stopped = true;
		controller.abort();
		unsubscribe?.();
		// A worker that sent the whole log only has its ID left to send, then closes itself
		if (!done) {
			worker.terminate();
		}
	};

	// Added together once loaded, since adding them one at a time redraws widgets and the entry browser for each
	const rest: LogWorkerEntry[] = [];
	const addEntry = ({ name, entryType, samples, metadata, video, embeddedLog }: LogWorkerEntry) => {
		const entry = data.addEntry(name, entryType, fromTransfer(samples), parseMetadata(metadata));
		if (video) {
			entry.video = video;
		}
		if (embeddedLog) {
			entry.embeddedLog = embeddedLog;
		}
	};
	worker.addEventListener('message', (event: MessageEvent<LogWorkerMessage>) => {
		if (event.data.type === 'recording-id') {
			onRecordingId?.(event.data.id);
			return;
		}
		if (stopped) {
			return;
		}

		const message = event.data;
		switch (message.type) {
			case 'embedded-parser':
				void import('@/extensions/embedded-parser')
					.then(({ chooseEmbedded }) => chooseEmbedded(message.file, message.port, controller.signal, selections))
					.catch((error: unknown) => message.port.postMessage({ error: String(error) }, []));
				break;
			case 'details':
				onDetails?.(message.details);
				break;
			case 'warning':
				onWarning?.(message.message);
				break;
			case 'progress':
				onProgress(message.progress);
				break;
			case 'schemas':
				for (const [name, fields] of message.structSchemas) {
					data.addStructSchema(name, fields);
				}
				// So entries are drawn as they arrive
				if (message.start !== undefined && message.end !== undefined) {
					data.setStartTime(message.start);
					data.extendTimeRange(message.start, message.end);
				}
				break;
			case 'catalog': {
				const catalog = new DataSet(() => {}, data.structSchemas);
				for (const { name, type, metadata } of message.entries) {
					catalog.addEntry(name, type, undefined, parseMetadata(metadata));
				}
				catalog.publish();
				data.setLogCatalog(catalog.entries);
				flushData();
				unsubscribe = followBindings(worker, message.bindings);
				break;
			}
			case 'entries':
				for (const entry of message.entries) {
					// The entries Studio shows are drawn as they arrive
					if (entry.priority) {
						addEntry(entry);
					} else {
						rest.push(entry);
					}
				}
				break;
			case 'done': {
				done = true;
				stopped = true;
				controller.abort();
				unsubscribe?.();
				data.setLogCatalog(undefined);
				for (const entry of rest) {
					addEntry(entry);
				}
				nameDevices(data);
				onProgress(1);
				let unread: UnreadEnd | undefined;
				if (message.start !== undefined && message.end !== undefined) {
					data.setStartTime(message.start);
					data.extendTimeRange(message.start, message.end);
					data.gaps.push(...message.gaps);
					// A partial last record is normal when the robot is turned off, and a little damage only loses about a second at the end
					if (message.unreadBytes > 64 * 1024) {
						const { size } = message;
						const after = message.end - message.start;
						unread = {
							percent: Math.ceil((message.unreadBytes / size) * 100),
							duration: (message.unreadBytes / (size - message.unreadBytes)) * after,
							after,
						};
					}
				}
				const { restored } = message;
				// In its own task, so showing the log as loaded isn't rendered in the same frame that adds its entries
				setTimeout(() => onLoaded(unread, restored, message.recovered));
				break;
			}
			case 'error':
				stop();
				onError(message.message);
				break;
			case 'fetched':
			case 'fetch-error':
				// Handled before the log is attached, see `fetchLogInWorker()`
				break;
		}
	});

	worker.addEventListener('error', (event) => {
		if (!stopped) {
			stop();
			onError(event.message);
		}
	});

	return { worker, stop };
}

/**
 * Parse a log file in a worker and add its entries to `data`. With `live`, a live session's recording is added on
 * Studio's clock, like the live session showed it. Transfers ownership of a buffer and returns a function that cancels loading.
 */
export function loadLog(
	contents: File | ArrayBuffer,
	data: DataSet,
	callbacks: LoadLogCallbacks,
	{ live = false, format = 'wpilog' }: { live?: boolean; format?: 'wpilog' | 'revlog' } = {},
): () => void {
	const { worker, stop } = attachLogWorker(data, callbacks);
	worker.postMessage(
		{ kind: 'buffer', contents, live, format, priority: logPriority() } satisfies LogWorkerRequest,
		contents instanceof ArrayBuffer ? [contents] : [],
	);
	return stop;
}

/** Transfer download chunks to the worker zero-copy. It starts sending entries once the download completes. */
export function loadLogStream(
	data: DataSet,
	totalBytes: number | undefined,
	callbacks: LoadLogCallbacks,
): LogStreamHandle {
	const { worker, stop } = attachLogWorker(data, callbacks);
	worker.postMessage({ kind: 'stream-start', totalBytes, priority: logPriority() } satisfies LogWorkerRequest, []);
	return {
		push: (chunk, downloadedBytes) => {
			worker.postMessage({ kind: 'stream-chunk', chunk, downloadedBytes } satisfies LogWorkerRequest, [chunk]);
		},
		finish: () => {
			worker.postMessage({ kind: 'stream-end' } satisfies LogWorkerRequest, []);
		},
		fail: (message) => {
			worker.postMessage({ kind: 'stream-error', message } satisfies LogWorkerRequest, []);
		},
		stop,
	};
}

/** A log the worker is downloading, whose headers and magic bytes were checked */
export type FetchingLog = {
	fileName: string;
	totalBytes: number | undefined;
	/** Add its entries to `data` as they're read, returns a function that cancels loading */
	attach: (data: DataSet, callbacks: LoadLogCallbacks) => () => void;
	/** Cancel the download */
	stop: () => void;
};

type FetchLogResult = { ok: true; log: FetchingLog } | { ok: false; error: OpenLogUrlError };

/**
 * Download and parse a log from a URL in a worker, so the download doesn't wait on the main thread. Resolves once its
 * headers and magic bytes were checked, or when `signal` aborts.
 */
export function fetchLogInWorker(url: string, signal: AbortSignal | undefined): Promise<FetchLogResult> {
	const worker = startLogWorker();
	const stop = () => worker.terminate();
	let resolveFetch!: (result: FetchLogResult) => void;
	const promise = new Promise<FetchLogResult>((resolve) => {
		resolveFetch = resolve;
	});
	const settle = (result: FetchLogResult) => {
		signal?.removeEventListener('abort', abort);
		worker.removeEventListener('error', crash);
		if (!result.ok) {
			stop();
		}
		resolveFetch(result);
	};
	const abort = () => settle({ ok: false, error: { kind: 'aborted', message: 'Canceled.', url } });
	const crash = (event: ErrorEvent) => settle({ ok: false, error: { kind: 'network', message: event.message, url } });
	const buffer = (event: MessageEvent<LogWorkerMessage>) => {
		const message = event.data;
		if (message.type === 'fetch-error') {
			settle({ ok: false, error: message.error });
		} else if (message.type === 'fetched') {
			// The worker waits to send more until it's attached
			const attach: FetchingLog['attach'] = (data, callbacks) => {
				worker.removeEventListener('message', buffer);
				const { stop: detach } = attachLogWorker(data, callbacks, worker);
				worker.postMessage({ kind: 'fetch-attached' } satisfies LogWorkerRequest, []);
				return detach;
			};
			settle({ ok: true, log: { fileName: message.fileName, totalBytes: message.totalBytes, attach, stop } });
		}
	};
	worker.addEventListener('message', buffer);
	worker.addEventListener('error', crash);
	if (signal?.aborted === true) {
		abort();
	} else {
		signal?.addEventListener('abort', abort, { once: true });
		worker.postMessage({ kind: 'fetch', url, priority: logPriority() } satisfies LogWorkerRequest, []);
	}
	return promise;
}
