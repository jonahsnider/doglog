// Shared HTTP and file validation for worker and extension downloads.
import { hootNotice, isHootFile } from '@/data/hoot';
import {
	authErrorMessage,
	corsErrorMessage,
	describeHttpError,
	guessLogFileName,
	htmlResponseMessage,
	isHtmlContentType,
} from '@/data/log-url';
import type { OpenLogUrlError } from '@/data/open-log-url';
import { isCompressedLog } from '@/data/compressed-log';

/** Whether the first 6 bytes start a plain or compressed WPILOG file */
export function hasWpilogMagic(header: Uint8Array): boolean {
	if (header.byteLength < 6) {
		return false;
	}
	return new TextDecoder().decode(header.subarray(0, 6)) === 'WPILOG' || isCompressedLog(header);
}

// HOOT has no leading signature. C19 and C21 store their version and layout after the bus name and build.
export const hootHeaderSize = 80;
export function hasHootHeader(bytes: Uint8Array): boolean {
	return (
		bytes.length > hootHeaderSize && ((bytes[70] === 19 && bytes[71] === 1) || (bytes[70] === 21 && bytes[71] === 2))
	);
}

// Version 1 starts with a firmware table or periodic frames. Version 2 starts with a signature.
export function hasRevlogHeader(bytes: Uint8Array): boolean {
	if (bytes.length < 3 || bytes[0]! > 15) {
		return false;
	}
	const idSize = (bytes[0]! & 3) + 1;
	const sizeSize = (bytes[0]! >>> 2) + 1;
	const offset = 1 + idSize + sizeSize;
	if (bytes.length < offset) {
		return false;
	}
	function read(at: number, count: number) {
		let value = 0;
		for (let i = count - 1; i >= 0; i--) {
			value = value * 256 + bytes[at + i]!;
		}
		return value;
	}
	const id = read(1, idSize);
	const size = read(1 + idSize, sizeSize);
	if (id === 3) {
		return size >= 8 && new TextDecoder().decode(bytes.subarray(offset, offset + 6)) === 'REVLOG';
	}
	return (id === 1 || id === 2) && size % (id === 1 ? 10 : 16) === 0 && bytes.length >= offset + Math.min(size, 10);
}

/** A log download whose headers and magic bytes were checked */
export type FetchedLog = {
	fileName: string;
	totalBytes: number | undefined;
	/** The first bytes read, enough to identify the format unless the download already ended */
	initial: Uint8Array<ArrayBuffer>;
	/** The rest of the download, unless it already ended */
	reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>> | undefined;
};

/** Read chunks until the format can be identified or the stream ends */
async function readLogHeader(
	reader: ReadableStreamDefaultReader<Uint8Array<ArrayBuffer>>,
): Promise<{ initial: Uint8Array<ArrayBuffer>; done: boolean }> {
	let initial: Uint8Array<ArrayBuffer> = new Uint8Array(0);
	while (initial.length <= hootHeaderSize && !hasWpilogMagic(initial)) {
		// oxlint-disable-next-line no-await-in-loop -- Each read depends on the header so far.
		const step = await reader.read();
		if (step.done) {
			return { initial, done: true };
		}
		if (initial.length === 0) {
			initial = step.value;
		} else {
			const joined = new Uint8Array(initial.length + step.value.length);
			joined.set(initial);
			joined.set(step.value, initial.length);
			initial = joined;
		}
	}
	return { initial, done: false };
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

type ParserDownload = Pick<FetchedLog, 'fileName' | 'totalBytes'> & { stream: ReadableStream<Uint8Array<ArrayBuffer>> };
type DownloadResult<T> = { ok: true; log: T } | { ok: false; error: OpenLogUrlError };
type DownloadOptions = { hasParser: (name: string) => boolean; signal: AbortSignal };

/** Fetch a log, checking its HTTP and file headers unless parser selection needs the original stream. */
export function fetchLog(url: string): Promise<DownloadResult<FetchedLog>>;
export function fetchLog(
	url: string,
	options: DownloadOptions | undefined,
): Promise<DownloadResult<FetchedLog | ParserDownload>>;
export async function fetchLog(
	url: string,
	options?: DownloadOptions,
): Promise<DownloadResult<FetchedLog | ParserDownload>> {
	const fail = (kind: OpenLogUrlError['kind'], message: string) =>
		({ ok: false, error: { kind, message, url } }) as const;

	let response: Response;
	try {
		response = await fetch(url, { signal: options?.signal });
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

	const disposition = response.headers.get('Content-Disposition');
	const finalUrl = response.url || url;
	// When the server compressed the HTTP response with gzip/br, Content-Length is compressed bytes while `body` yields
	// decoded bytes, so omit Content-Length unless no Content-Encoding is set
	const encoding = response.headers.get('Content-Encoding');
	const totalBytes =
		encoding !== null && encoding !== '' ? undefined : parseContentLength(response.headers.get('Content-Length'));
	const name = guessLogFileName(finalUrl, disposition);
	if (options?.hasParser(name) === true) {
		return { ok: true, log: { fileName: name, totalBytes, stream: body } };
	}
	const reader = body.getReader();
	let initial: Uint8Array<ArrayBuffer>;
	let done: boolean;
	try {
		({ initial, done } = await readLogHeader(reader));
	} catch (caught) {
		return fail('network', `Download failed: ${caught instanceof Error ? caught.message : String(caught)}`);
	}
	const revlog = hasRevlogHeader(initial);
	const fileName = guessLogFileName(finalUrl, disposition, revlog ? 'revlog' : 'wpilog');
	const unknownFormat = !revlog && !hasWpilogMagic(initial);
	if (isHootFile(fileName) || (unknownFormat && hasHootHeader(initial))) {
		void reader.cancel();
		return fail('hoot', hootNotice.description);
	}
	if (unknownFormat) {
		void reader.cancel();
		return fail('invalid-log', initial.byteLength === 0 ? "It's empty." : "It isn't a WPILOG or REV log.");
	}

	return { ok: true, log: { fileName, totalBytes, initial, reader: done ? undefined : reader } };
}
