import type { RecordingDetails } from '../../../packages/extension-sdk/src/parser';
import { detectParsers, type ParserChoice, type ParserSession } from './log-parsers';
import { chooseParser } from './choose-parser';
import { reportDiagnostic } from './diagnostics';
import { loadLog, attachLogWorker, type LoadLogCallbacks } from '@/data/log-source';
import type { DataSet } from '@/data/data-set';
import { isHootFile, hootNotice } from '@/data/hoot';
import type { ParserRequest } from '@/data/parser-port';
import { logPriority } from '@/data/log-priority';
import type { LogWorkerRequest } from '@/data/log-worker';

function loadParser(request: ParserRequest, data: DataSet, callbacks: LoadLogCallbacks) {
	const { worker, stop } = attachLogWorker(data, callbacks);
	const transfers: Transferable[] = [request.port];
	if (!(request.contents instanceof File)) {
		transfers.push(request.contents);
	}
	try {
		worker.postMessage({ ...request, priority: logPriority() } satisfies LogWorkerRequest, transfers);
	} catch (error) {
		stop();
		throw error;
	}
	return stop;
}

export function loadWithParsers(
	name: string,
	input: File | ReadableStream<Uint8Array<ArrayBuffer>>,
	data: DataSet,
	callbacks: LoadLogCallbacks,
	cancel: () => void,
	options:
		| { preferred: { key: string; id: string } }
		| { loaded: (session: ParserSession, file: File) => void; retry: () => DataSet },
) {
	const controller = new AbortController();
	const { signal } = controller;
	let stopReading: (() => void) | undefined;

	const stop = () => {
		stopReading?.();
		controller.abort();
	};
	function attempt(selected: ParserChoice, contents: typeof input, target: DataSet, alternatives: boolean) {
		return new Promise<void>((resolve, reject) => {
			let settled = false;
			let details: RecordingDetails | undefined;
			const onError = (message: string) => {
				if (settled) {
					return;
				}
				settled = true;
				stopReading?.();
				if (
					!signal.aborted &&
					'port' in selected &&
					(selected.signal.aborted || !alternatives) &&
					target.entries.size > 0
				) {
					target.setLogCatalog(undefined);
					callbacks.onWarning?.(`Only part of the recording was read. ${message}`);
					reportDiagnostic(selected.key, selected.id, 'error', message);
					callbacks.onLoaded(undefined, undefined, false);
					callbacks.onRecordingId?.(undefined);
					resolve();
				} else {
					reject(new Error(message));
				}
			};
			const startedAt = performance.now();
			const handlers: LoadLogCallbacks = {
				...callbacks,
				onError,
				onDetails(value) {
					details = value;
				},
				onLoaded(...args) {
					if (settled || signal.aborted) {
						return;
					}
					settled = true;
					if (details) {
						callbacks.onDetails?.(details);
					}
					if ('port' in selected) {
						reportDiagnostic(
							selected.key,
							selected.id,
							'info',
							`${selected.name} loaded in ${Math.round(performance.now() - startedAt)} ms.`,
						);
					}
					callbacks.onLoaded(...args);
					if ('port' in selected && contents instanceof File && !signal.aborted && 'loaded' in options) {
						options.loaded(selected, contents);
					}
					resolve();
				},
			};
			if ('format' in selected && contents instanceof File) {
				stopReading = loadLog(contents, target, handlers, { format: selected.format });
			} else if ('port' in selected) {
				selected.signal.throwIfAborted();
				selected.signal.addEventListener('abort', () => onError('The parser was disabled.'), { once: true });
				stopReading = loadParser(
					{ kind: 'parser', port: selected.port, contents, name: selected.name },
					target,
					handlers,
				);
			} else {
				reject(new Error('This parser requires a complete recording.'));
			}
		});
	}
	async function run() {
		const {
			choices,
			contents,
			error: detectionError,
		} = await detectParsers(name, input, signal, 'preferred' in options ? options.preferred : undefined);
		let failure: string | undefined;
		if (choices.length === 0) {
			throw new Error(
				detectionError ??
					(isHootFile(name) ? hootNotice.description : 'No installed parser recognizes this recording.'),
			);
		}
		while (choices.length > 0) {
			signal.throwIfAborted();
			const index =
				choices.length === 1 && failure === undefined ? 0 : await chooseParser(name, choices, signal, failure); // oxlint-disable-line no-await-in-loop
			signal.throwIfAborted();
			if (index === undefined) {
				cancel();
				return;
			}
			const selected = choices.splice(index, 1)[0]!;
			try {
				// oxlint-disable-next-line no-await-in-loop -- Retry only after the selected parser fails.
				await attempt(
					selected,
					contents,
					failure !== undefined && 'retry' in options ? options.retry() : data,
					choices.length > 0,
				);
				return;
			} catch (error) {
				stopReading?.();
				if ('port' in selected) {
					selected.stop();
					reportDiagnostic(selected.key, selected.id, 'error', String(error));
				}
				if (choices.length === 0) {
					throw error;
				}
				failure = error instanceof Error ? error.message : String(error);
			}
		}
	}
	void run()
		.catch((error: unknown) => {
			if (!signal.aborted) {
				callbacks.onError(error instanceof Error ? error.message : String(error));
			}
		})
		.finally(stop);
	return stop;
}
