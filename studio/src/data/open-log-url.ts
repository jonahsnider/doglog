import { fetchLogInWorker } from '@/data/log-source';
import { initialLogLabel, isMixedContentUrl, mixedContentMessage, normalizeLogUrl } from '@/data/log-url';
import { openLogUrlDesktop, showUrlErrorToast } from '@/data/open-log-url-desktop';
import { openFetchedLog } from '@/data/source';

export type OpenLogUrlErrorKind =
	| 'invalid'
	| 'mixed-content'
	| 'cors'
	| 'auth'
	| 'html'
	| 'http'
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

	const fetched = await fetchLogInWorker(normalized.href, options.signal);
	if (!fetched.ok) {
		return fetched.error.kind === 'aborted' ? fetched : failBeforeStream(fetched.error);
	}
	const { fileName } = fetched.log;
	return { ok: true, fileName, id: openFetchedLog(fetched.log, options.onError) };
}

/**
 * Validate and stream a WPILOG or `.wpilogxz` file from an HTTP(S) URL.
 * Validates headers and the first 6 magic bytes before adding it to the window's sources.
 */
export function openLogUrl(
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
		return Promise.resolve({ ok: false, error });
	}
	return STUDIO_DESKTOP
		? openLogUrlDesktop(normalized, { signal: options?.signal, showToast, onError: options?.onError })
		: openLogUrlWeb(normalized, { signal: options?.signal, showToast, onError: options?.onError });
}
