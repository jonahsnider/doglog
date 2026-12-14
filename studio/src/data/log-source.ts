import type { DataSet } from '@/data/data-set';
import { parseMetadata } from '@/data/data-store';
import { nameDevices } from '@/data/device-names';
import { boundEntryNames, builtInPrefixes } from '@/data/live-priority';
import { hasWpilogMagic } from '@/data/fetch-log';
import type { LogPriority, LogWorkerEntry, LogWorkerMessage, LogWorkerRequest, RestoredLog } from '@/data/log-worker';
import type { OpenLogUrlError } from '@/data/open-log-url';
import { fromTransfer } from '@/data/samples';

export type LogInput = File | { name: string; contents: ArrayBuffer };

export const logFileExtension = /\.(wpilog(?:xz)?|hoot)$/iu;

/** Whether a file is a WPILOG file, or an XZ-compressed one (`.wpilogxz`) */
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
	/** Called with the fraction parsed/downloaded from 0 to 1, or `undefined` when indeterminate */
	onProgress: (progress: number | undefined) => void;
	/**
	 * `unread` is unset when the whole log was read, or all but a partial last record. `restored` is the live session a
	 * recording loaded with `live` recorded.
	 */
	onLoaded: (unread: UnreadEnd | undefined, restored: RestoredLog | undefined) => void;
	onError: (message: string) => void;
};

export type LogStreamHandle = {
	push: (chunk: ArrayBuffer, downloadedBytes: number) => void;
	finish: () => void;
	fail: (message: string) => void;
	stop: () => void;
};

/**
 * Share of a log's progress for parsing or downloading it, the rest is for sending its entries from the worker. Sending
 * them takes about a fifth as long as parsing, so the progress moves at about the same speed through both.
 */
const parseShare = 0.85;

function startLogWorker(): Worker {
	return new Worker(new URL('./log-worker.ts', import.meta.url), { type: 'module' });
}

/** Add the entries `worker` reads to `data` */
function attachLogWorker(
	data: DataSet,
	{ onProgress, onLoaded, onError }: LoadLogCallbacks,
	worker = startLogWorker(),
): { worker: Worker; stop: () => void } {
	let stopped = false;

	const stop = () => {
		stopped = true;
		worker.terminate();
	};

	// Added together once loaded, since adding them one at a time redraws widgets and the entry browser for each
	const rest: LogWorkerEntry[] = [];
	const addEntry = ({ name, entryType, samples, metadata, embeddedLog }: LogWorkerEntry) => {
		const entry = data.addEntry(name, entryType, fromTransfer(samples), parseMetadata(metadata));
		if (embeddedLog) {
			entry.embeddedLog = embeddedLog;
		}
	};
	// Fraction parsed or downloaded, `undefined` when indeterminate
	let parsed: number | undefined = 0;
	// Whether the whole log was read, until then the progress is only for reading it
	let read = false;
	let totalSamples = 0;
	let sentSamples = 0;
	let shown: number | undefined = 0;
	// Whole percents, so a log with many entries doesn't rerender the progress bar for each
	const showProgress = () => {
		const sent = read && totalSamples > 0 ? sentSamples / totalSamples : 0;
		const progress =
			parsed === undefined ? undefined : Math.floor((parsed * parseShare + sent * (1 - parseShare)) * 100) / 100;
		if (progress !== shown) {
			shown = progress;
			onProgress(progress);
		}
	};

	worker.addEventListener('message', (event: MessageEvent<LogWorkerMessage>) => {
		if (stopped) {
			return;
		}

		const message = event.data;
		switch (message.type) {
			case 'progress':
				parsed = message.progress;
				showProgress();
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
				totalSamples += message.samples;
				// Read, even when a damaged end kept it from reaching 100%
				if (message.read) {
					read = true;
					if (parsed !== undefined) {
						parsed = 1;
					}
				}
				showProgress();
				break;
			case 'entries':
				for (const entry of message.entries) {
					// The entries Studio shows are drawn as they arrive
					if (entry.priority) {
						addEntry(entry);
					} else {
						rest.push(entry);
					}
					sentSamples += entry.samples.length;
				}
				showProgress();
				break;
			case 'done': {
				// The worker closes itself
				stopped = true;
				for (const entry of rest) {
					addEntry(entry);
				}
				nameDevices(data);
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
				setTimeout(() => onLoaded(unread, restored));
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

/** The entries dashboards use, so they're sent first, see `LogPriority` */
function logPriority(): LogPriority {
	return { names: boundEntryNames(), prefixes: builtInPrefixes };
}

/**
 * Parse a log file in a worker and add its entries to `data`. With `live`, a live session's recording is added on
 * Studio's clock, like the live session showed it. Transfers ownership of a buffer and returns a function that cancels loading.
 */
export function loadLog(
	contents: File | ArrayBuffer,
	data: DataSet,
	callbacks: LoadLogCallbacks,
	{ live = false, format = 'wpilog' }: { live?: boolean; format?: 'wpilog' | 'hoot' } = {},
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
				// After the frame that shows the log, which the download would otherwise slow down on a computer with few cores
				requestAnimationFrame(() => {
					setTimeout(() => worker.postMessage({ kind: 'fetch-attached' } satisfies LogWorkerRequest, []));
				});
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
