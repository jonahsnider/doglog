import { formatTime } from '@/timeline/format-time';
import { parseTime } from '@/timeline/parse-time';

/** An offset (µs) with its sign, ex. `+1:11.74` */
export function formatOffset(offset: number): string {
	const text = formatTime(offset, 0);
	return text.startsWith('-') ? text : `+${text}`;
}

/** Parse an offset typed like `formatOffset()` shows it, or as seconds, ex. `-4.2`. `undefined` if it isn't one. */
export function parseOffset(text: string): number | undefined {
	const match = /^\s*([+\-−])?\s*(.*)$/u.exec(text)!;
	const time = parseTime(match[2]!, 0);
	return time === undefined ? undefined : match[1] === undefined || match[1] === '+' ? time : -time;
}
