import { showHootNotice } from '@/components/hoot-notice-handle';
import { hootNotice, isHootFile } from '@/data/hoot';
import { fetchLog } from '@/data/fetch-log';
import { hasLogParser, parserExtensions, parsersReady } from '@/extensions/log-parsers';
import { fetchLogInWorker } from '@/data/log-source';
import { initialLogLabel, isMixedContentUrl, mixedContentMessage, normalizeLogUrl } from '@/data/log-url';
import { openLogUrlDesktop, openUrlStream, showUrlErrorToast } from '@/data/open-log-url-desktop';
import { openFetchedLog, openLogStream } from '@/data/source';

export type OpenLogUrlErrorKind =
	| 'invalid'
	| 'mixed-content'
	| 'cors'
	| 'auth'
	| 'html'
	| 'http'
	| 'hoot'
	| 'invalid-log'
	| 'network'
	| 'aborted';

export type OpenLogUrlError = {
	kind: OpenLogUrlErrorKind;
	message: string;
	/** Normalized URL, when valid */
	url?: string;
};

export type OpenLogUrlResult =
	/** `id` is the log's in the window's sources */
	{ ok: true; fileName: string; id: string } | { ok: false; error: OpenLogUrlError };

async function openLogUrlWeb(
	normalized: URL,
	options: { signal?: AbortSignal; showToast: boolean; onError?: (message: string) => void },
): Promise<OpenLogUrlResult> {
	const label = initialLogLabel(normalized.href);
	const failBeforeStream = (error: OpenLogUrlError): OpenLogUrlResult => {
		if (options.showToast) {
			showUrlErrorToast(`Couldn't open ${label}`, error);
		}
		if (error.kind !== 'aborted') {
			options.onError?.(error.message);
		}
		return { ok: false, error };
	};

	if (isMixedContentUrl(normalized)) {
		return failBeforeStream({ kind: 'mixed-content', message: mixedContentMessage, url: normalized.href });
	}

	const controller = new AbortController();
	const cancel = () => controller.abort();
	const fetchWithParsers = async () => {
		options.signal?.addEventListener('abort', cancel, { once: true });
		const result = await fetchLog(normalized.href, { hasParser: hasLogParser, signal: controller.signal });
		options.signal?.removeEventListener('abort', cancel);
		return result;
	};
	const fetched =
		parserExtensions().length === 0
			? await fetchLogInWorker(normalized.href, options.signal)
			: await fetchWithParsers();
	if (controller.signal.aborted) {
		return { ok: false, error: { kind: 'aborted', message: 'Canceled.', url: normalized.href } };
	}
	if (!fetched.ok) {
		if (fetched.error.kind === 'hoot') {
			showHootNotice(options.onError);
			return fetched;
		}
		return fetched.error.kind === 'aborted' ? fetched : failBeforeStream(fetched.error);
	}
	const { fileName } = fetched.log;
	if ('stream' in fetched.log) {
		return openUrlStream(fileName, fetched.log.stream, fetched.log.totalBytes, cancel, options.onError);
	}
	if ('reader' in fetched.log) {
		// An installed parser can match a server-supplied name, so only now do we know this is a built-in.
		const { initial, reader, totalBytes } = fetched.log;
		const stream = openLogStream({ name: fileName, totalBytes, onCancel: cancel, onError: options.onError });
		let downloaded = initial.byteLength;
		const push = (chunk: Uint8Array<ArrayBuffer>) => {
			stream.push(chunk.byteLength === chunk.buffer.byteLength ? chunk.buffer : chunk.slice().buffer, downloaded);
		};
		push(initial);
		const pump = async () => {
			try {
				// oxlint-disable-next-line no-await-in-loop -- Read the download in order.
				for (let step = await reader?.read(); step && !step.done; step = await reader!.read()) {
					const chunk = step.value;
					downloaded += chunk.byteLength;
					push(chunk);
				}
				if (totalBytes !== undefined && downloaded < totalBytes) {
					stream.fail('Download ended early (connection interrupted).');
				} else {
					stream.finish();
				}
			} catch (error) {
				stream.fail(`Download failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		};
		void pump();
		return { ok: true, fileName, id: stream.id };
	}
	return { ok: true, fileName, id: openFetchedLog(fetched.log, options.onError) };
}

/**
 * Validate and stream a log from an HTTP(S) URL.
 * Validates HTTP and file headers before adding it to the window's sources.
 */
export async function openLogUrl(
	rawUrl: string,
	options?: { signal?: AbortSignal; showToast?: boolean; onError?: (message: string) => void },
): Promise<OpenLogUrlResult> {
	const showToast = options?.showToast ?? true;
	const normalized = normalizeLogUrl(rawUrl);
	if (normalized === undefined) {
		const error: OpenLogUrlError = {
			kind: 'invalid',
			message: 'Enter a valid http:// or https:// URL.',
		};
		if (showToast) {
			showUrlErrorToast("Couldn't open log URL", error);
		}
		options?.onError?.(error.message);
		return { ok: false, error };
	}
	await parsersReady();
	if (options?.signal?.aborted === true) {
		return { ok: false, error: { kind: 'aborted', message: 'Canceled.', url: normalized.href } };
	}
	const label = initialLogLabel(normalized.href);
	if (isHootFile(label) && !hasLogParser(label)) {
		showHootNotice(options?.onError);
		return {
			ok: false,
			error: { kind: 'hoot', message: hootNotice.description, url: normalized.href },
		};
	}
	return STUDIO_NATIVE
		? openLogUrlDesktop(normalized, { signal: options?.signal, showToast, onError: options?.onError })
		: openLogUrlWeb(normalized, { signal: options?.signal, showToast, onError: options?.onError });
}
