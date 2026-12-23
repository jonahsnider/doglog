import { hasRevlogHeader, hasWpilogMagic } from '@/data/fetch-log';
import { LogReader } from '@/data/log-reader';
import { VendorLogReader } from '@/data/vendor-log-reader';

/** Only these readers run directly in the log worker. */
export const builtinParsers = {
	wpilog: { detect: hasWpilogMagic, Reader: LogReader },
	revlog: { detect: hasRevlogHeader, Reader: VendorLogReader },
} as const;
