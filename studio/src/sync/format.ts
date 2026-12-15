import type { Run } from '@/sync/runs';
import { convert } from 'convert';
import { parseLogName } from '@/sync/log-names';

/** Format a number of bytes in the unit that reads best, ex. `2 GB` */
export function formatSize(bytes: number): string {
	// oxlint-disable-next-line oxc/number-arg-out-of-range -- `convert`'s toString takes decimal places, not a radix
	return convert(bytes, 'bytes').to('best').toString(0);
}

export const dateTimeFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

// Double elimination started in 2023. Keep the field's match number for storage and sync.
export function matchLabel(match: string | undefined, start: number | undefined): string | undefined {
	if (start === undefined || start < Date.UTC(2023, 0)) {
		return match;
	}
	return match?.replace(/\bE(1[456])$/u, (_, number: string) => `F${Number(number) - 13}`);
}

export function runMatchLabel(run: Run): string | undefined {
	return matchLabel(run.match, run.start);
}

/** A short name for a log a person recognizes, ex. `CAPH Q12` for a match or when it started otherwise, and which part it is of a split log */
export function logLabel(name: string): string {
	const parsed = parseLogName(name);
	if (!parsed) {
		return name;
	}
	const label = matchLabel(parsed.match?.label, parsed.date.getTime()) ?? dateTimeFormat.format(parsed.date);
	return parsed.part === undefined ? label : `${label} (part ${parsed.part})`;
}
