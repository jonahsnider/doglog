import { isCompressedLog, isZstd } from '@/data/compressed-log';
import { hasHootHeader, hasRevlogHeader, hasWpilogMagic } from '@/data/fetch-log';
import { guessLogFileName } from '@/data/log-url';

/** Android passes a bounded prefix as signed bytes and keeps the response stream on the device. */
export function downloadInfo(url: string, disposition: string | null, prefix: number[]) {
	const bytes = Uint8Array.from(prefix);
	let ext: string;
	if (isZstd(bytes)) {
		ext = 'wpilog.zst';
	} else if (isCompressedLog(bytes)) {
		ext = 'wpilogxz';
	} else if (hasWpilogMagic(bytes)) {
		ext = 'wpilog';
	} else if (hasRevlogHeader(bytes)) {
		ext = 'revlog';
	} else if (hasHootHeader(bytes)) {
		ext = 'hoot';
	} else {
		return null;
	}
	const name = guessLogFileName(url, disposition, ext);
	return { name: name.startsWith('.') ? 'log' : name, ext };
}
