import { flushData } from '@/data/data-store';
import { automaticLogOffset, lineUpLog, logOffset, setLogOffset } from '@/data/source-line-up';
import type { LogSource } from '@/data/source-store';
import { formatOffset, parseOffset } from '@/timeline/time-offset';

/** Commands for a native prompt like the web's `SourceOffset` field. `findLog` finds a log by the app's ID for it. */
export function sourceOffsets(findLog: (id: string) => LogSource | undefined) {
	return {
		/** The offset the user typed, blank while the log is lined up automatically, and the automatic one */
		sourceOffset(id: string) {
			const log = findLog(id);
			const offset = log && logOffset(log.id);
			if (log === undefined || offset === undefined) {
				throw new Error('This log no longer has a time offset.');
			}
			return {
				value: log.manualOffset === true ? formatOffset(offset) : '',
				automatic: formatOffset(automaticLogOffset(log.id) ?? offset),
			};
		},
		/** Move a log by a typed offset, or line it up automatically when blank. Returns a message if it isn't an offset. */
		setSourceOffset(id: string, text: string) {
			const log = findLog(id);
			if (!log) {
				throw new Error('This source is no longer open.');
			}
			if (text.trim() === '') {
				lineUpLog(log.id);
			} else {
				const offset = parseOffset(text);
				if (offset === undefined) {
					return 'Enter an offset, ex. +1:05.50, or leave it blank to line up automatically';
				}
				setLogOffset(log.id, offset);
			}
			flushData();
			return null;
		},
	};
}
