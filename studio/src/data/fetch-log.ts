// Fetches a log from a URL in the log worker, so the download doesn't wait on the main thread
import {
	authErrorMessage,
	corsErrorMessage,
	describeHttpError,
	guessLogFileName,
	htmlResponseMessage,
	isHtmlContentType,
} from '@/data/log-url';
import type { OpenLogUrlError } from '@/data/open-log-url';
import { isXz } from '@/data/xz';

/** Whether the first 6 bytes start a WPILOG or XZ-compressed WPILOG file */
export function hasWpilogMagic(header: Uint8Array): boolean {
	if (header.byteLength < 6) {
		return false;
	}
	return new TextDecoder().decode(header.subarray(0, 6)) === 'WPILOG' || isXz(header);
}

/** A log download whose headers and magic bytes were checked */
export type FetchedLog = {
	fileName: string;
	totalBytes: number | undefined;
	/** The first bytes read, at least 6 unless the download already ended */
	initial: Uint8Array;
	/** The rest of the download, unless it already ended */
	reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
};

/** Read chunks until at least 6 bytes are buffered or the stream ends */
async function readInitialMagic(
	reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<{ initial: Uint8Array; done: boolean }> {
	const chunks: Uint8Array[] = [];
	let length = 0;
	let done = false;
	while (length < 6 && !done) {
		// oxlint-disable-next-line no-await-in-loop -- Each read depends on the length so far
		const step = await reader.read();
		done = step.done;
		if (!step.done && step.value.byteLength > 0) {
			chunks.push(step.value);
			length += step.value.byteLength;
		}
	}
	const initial = new Uint8Array(length);
	let offset = 0;
	for (const chunk of chunks) {
		initial.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return { initial, done };
}

function parseContentLength(header: string | null): number | undefined {
	if (header === null || !/^\d+$/u.test(header.trim())) {
		return undefined;
	}
	const value = Math.trunc(Number(header.trim()));
	return Number.isSafeInteger(value) ? value : undefined;
}

/** Why a response isn't a log, from its status and headers */
function rejectResponse(response: Response): [OpenLogUrlError['kind'], string] | undefined {
	if (response.status === 401 || response.status === 403) {
		return ['auth', authErrorMessage];
	}
	if (!response.ok) {
		return ['http', describeHttpError(response.status, response.statusText)];
	}
	if (isHtmlContentType(response.headers.get('Content-Type'))) {
		return ['html', htmlResponseMessage];
	}
	// Reject non-HTTP(S) redirects if the browser exposed a different final URL
	if (response.url !== '' && !/^https?:/iu.test(response.url)) {
		return ['invalid', 'Redirected to an unsupported URL scheme.'];
	}
	return undefined;
}

/** Fetch a WPILOG or `.wpilogxz` file, checking its headers and first 6 bytes */
export async function fetchLog(
	url: string,
): Promise<{ ok: true; log: FetchedLog } | { ok: false; error: OpenLogUrlError }> {
	const fail = (kind: OpenLogUrlError['kind'], message: string) =>
		({ ok: false, error: { kind, message, url } }) as const;

	let response: Response;
	try {
		response = await fetch(url);
	} catch (caught) {
		// Browsers throw TypeError for both CORS blocks and unreachable hosts
		return caught instanceof TypeError
			? fail('cors', corsErrorMessage)
			: fail('network', caught instanceof Error ? caught.message : String(caught));
	}

	const { body } = response;
	const rejected = rejectResponse(response);
	if (rejected !== undefined || body === null) {
		void body?.cancel();
		return fail(...(rejected ?? ['invalid-log', "It's empty."]));
	}

	const reader = body.getReader();
	let initial: Uint8Array;
	let done: boolean;
	try {
		({ initial, done } = await readInitialMagic(reader));
	} catch (caught) {
		return fail('network', `Download failed: ${caught instanceof Error ? caught.message : String(caught)}`);
	}
	if (initial.byteLength === 0 || !hasWpilogMagic(initial)) {
		void reader.cancel();
		return fail('invalid-log', initial.byteLength === 0 ? "It's empty." : "It isn't a WPILOG file.");
	}

	// When the server compressed the HTTP response with gzip/br, Content-Length is compressed bytes while `body` yields
	// decoded bytes, so omit Content-Length unless no Content-Encoding is set
	const encoding = response.headers.get('Content-Encoding');
	return {
		ok: true,
		log: {
			fileName: guessLogFileName(response.url || url, response.headers.get('Content-Disposition')),
			totalBytes:
				encoding !== null && encoding !== '' ? undefined : parseContentLength(response.headers.get('Content-Length')),
			initial,
			reader: done ? undefined : reader,
		},
	};
}
