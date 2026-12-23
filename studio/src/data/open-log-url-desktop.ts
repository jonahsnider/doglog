import { showHootNotice } from '@/components/hoot-notice-handle';
import { hootNotice, isHootFile } from '@/data/hoot';
import { Channel, invoke } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';
import { toastManager } from '@/components/toast';
import { guessLogFileName, initialLogLabel } from '@/data/log-url';
import type { OpenLogUrlError, OpenLogUrlErrorKind, OpenLogUrlResult } from '@/data/open-log-url';
import { hasLogParser, parserExtensions } from '@/extensions/log-parsers';
import { getSources, openLogStream, openPendingLog } from '@/data/source';

type StartedLogUrl = {
	id: number;
	finalUrl: string;
	format: 'wpilog' | 'hoot' | 'revlog' | 'unknown';
	contentDisposition: string | null;
	contentLength: number | null;
};

type RustStartError = {
	finalUrl?: string | null;
	contentDisposition?: string | null;
	kind?: string;
	message?: string;
};

const frameChunk = 0;
const frameEnd = 1;
const frameError = 2;
const textDecoder = new TextDecoder();

function isErrorKind(value: string | undefined): value is OpenLogUrlErrorKind {
	return (
		value === 'invalid' ||
		value === 'mixed-content' ||
		value === 'cors' ||
		value === 'auth' ||
		value === 'html' ||
		value === 'http' ||
		value === 'invalid-log' ||
		value === 'network' ||
		value === 'aborted'
	);
}

function parseDesktopStartError(error: unknown, url: string): OpenLogUrlError {
	if (typeof error === 'object' && error !== null) {
		const { kind, message, finalUrl, contentDisposition } = error as RustStartError;
		const name = typeof finalUrl === 'string' ? guessLogFileName(finalUrl, contentDisposition) : undefined;
		if (name !== undefined && isHootFile(name) && !hasLogParser(name)) {
			return { kind: 'hoot', message: hootNotice.description, url };
		}
		if (isErrorKind(kind) && typeof message === 'string') {
			return { kind, message, url };
		}
	}
	return { kind: 'network', message: error instanceof Error ? error.message : String(error), url };
}

export function showUrlErrorToast(title: string, error: OpenLogUrlError): void {
	if (error.kind === 'aborted') {
		return;
	}
	const offerBrowser = STUDIO_NATIVE && (error.kind === 'html' || error.kind === 'auth') && error.url !== undefined;
	toastManager.add({
		type: 'error',
		title,
		description: error.message,
		actionProps: offerBrowser ? { children: 'Open in browser', onClick: () => void openUrl(error.url!) } : undefined,
	});
}

export function openUrlStream(
	fileName: string,
	stream: ReadableStream<Uint8Array<ArrayBuffer>>,
	size: number | undefined,
	cancel: () => void,
	onError?: (message: string) => void,
): OpenLogUrlResult {
	const pending = openPendingLog(fileName, onError);
	if (pending === null || pending === undefined) {
		cancel();
		const existing = getSources().logs.find((log) => log.fileName === fileName);
		return existing
			? { ok: true, fileName, id: existing.id }
			: { ok: false, error: { kind: 'hoot', message: hootNotice.description } };
	}
	pending.stream(stream, size, cancel);
	return { ok: true, fileName, id: pending.id };
}

/** Stream a remote log URL natively through Rust (no browser CORS limits) */
export async function openLogUrlDesktop(
	normalized: URL,
	options: { signal?: AbortSignal; showToast: boolean; onError?: (message: string) => void },
): Promise<OpenLogUrlResult> {
	const label = initialLogLabel(normalized.href);
	let stream: Pick<ReturnType<typeof openLogStream>, 'push' | 'finish' | 'fail'> | undefined;
	let received: (() => void) | undefined;
	const channel = new Channel<ArrayBuffer>((frame) => {
		if (stream === undefined || frame.byteLength < 9) {
			return;
		}
		const view = new DataView(frame);
		const tag = view.getUint8(0);
		// Safe up to 2^53 - 1 bytes
		const downloaded = view.getUint32(1, true) + view.getUint32(5, true) * 2 ** 32;
		switch (tag) {
			case frameChunk:
				stream.push(frame.slice(9), downloaded);
				break;
			case frameEnd:
				stream.finish();
				break;
			case frameError: {
				const message = textDecoder.decode(new Uint8Array(frame, 9));
				stream.fail(message);
				break;
			}
		}
		received?.();
	});

	let started: StartedLogUrl;
	try {
		started = await invoke<StartedLogUrl>('start_log_url', {
			url: normalized.href,
			onEvent: channel,
			allowCustom: parserExtensions().length > 0,
		});
	} catch (caught) {
		if (options.signal?.aborted === true) {
			return { ok: false, error: { kind: 'aborted', message: 'Canceled.', url: normalized.href } };
		}
		const error = parseDesktopStartError(caught, normalized.href);
		if (error.kind === 'hoot') {
			showHootNotice(options.onError);
			return { ok: false, error };
		}
		if (options.showToast) {
			showUrlErrorToast(`Couldn't open ${label}`, error);
		}
		options.onError?.(error.message);
		return { ok: false, error };
	}

	if (options.signal?.aborted === true) {
		void invoke('cancel_log_url', { id: started.id });
		return { ok: false, error: { kind: 'aborted', message: 'Canceled.', url: normalized.href } };
	}

	const fileName = guessLogFileName(
		started.finalUrl,
		started.contentDisposition,
		started.format === 'unknown' ? undefined : started.format,
	);
	const cancel = () => void invoke('cancel_log_url', { id: started.id });
	const totalBytes = started.contentLength ?? undefined;
	if (hasLogParser(fileName)) {
		const stop = () => {
			if (stream !== undefined) {
				stream = undefined;
				received?.();
				cancel();
			}
		};
		const input = new ReadableStream<Uint8Array<ArrayBuffer>>({
			start(controller) {
				stream = {
					push: (chunk) => controller.enqueue(new Uint8Array(chunk)),
					finish: () => controller.close(),
					fail: (message) => controller.error(new Error(message)),
				};
			},
			async pull(controller) {
				if (stream === undefined) {
					controller.close();
					return;
				}
				// Wait for the channel frame before asking Rust for another chunk.
				const frame = new Promise<void>((resolve) => {
					received = resolve;
				});
				try {
					await invoke('resume_log_url', { id: started.id, continuous: false });
					await frame;
				} catch (error) {
					stop();
					throw error;
				}
			},
			cancel: stop,
		});
		return openUrlStream(fileName, input, totalBytes, stop, options.onError);
	}
	if (started.format === 'hoot' || isHootFile(fileName)) {
		cancel();
		showHootNotice(options.onError);
		return { ok: false, error: { kind: 'hoot', message: hootNotice.description, url: normalized.href } };
	}
	if (started.format === 'unknown') {
		cancel();
		const error: OpenLogUrlError = {
			kind: 'invalid-log',
			message: "It isn't a WPILOG or REV log.",
			url: normalized.href,
		};
		if (options.showToast) {
			showUrlErrorToast(`Couldn't open ${label}`, error);
		}
		options.onError?.(error.message);
		return { ok: false, error };
	}
	const builtin = openLogStream({ name: fileName, totalBytes, onCancel: cancel, onError: options.onError });
	stream = builtin;
	if (builtin.isActive()) {
		void invoke('resume_log_url', { id: started.id, continuous: true }).catch((error: unknown) => {
			cancel();
			builtin.fail(String(error));
		});
	}
	return { ok: true, fileName, id: builtin.id };
}
