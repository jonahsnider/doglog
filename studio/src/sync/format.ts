import type { Run } from '@/sync/runs';
import { convert } from 'convert';
import { type MatchType, parseLogName } from '@/sync/log-names';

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

export const matchTypeLabels: Record<MatchType, string> = {
	practice: 'Practice match',
	qualification: 'Qualification match',
	elimination: 'Elimination match',
};

export function runMatchLabel(run: Run): string | undefined {
	return matchLabel(run.match, run.start);
}

/** A short name for a log a person recognizes, ex. `Q12 CAPH` for a match or when it started otherwise, and which part it is of a split log */
export function logLabel(name: string): string {
	const parsed = parseLogName(name);
	if (!parsed) {
		return name;
	}
	const match = matchLabel(parsed.match?.label, parsed.date.getTime());
	const label = match?.replace(/^(.+) (\S+)$/u, '$2 $1') ?? dateTimeFormat.format(parsed.date);
	return parsed.part === undefined ? label : `${label} (part ${parsed.part})`;
}

const minuteFormat = new Intl.NumberFormat('en', { style: 'unit', unit: 'minute', unitDisplay: 'long' });
const hourFormat = new Intl.NumberFormat('en', { style: 'unit', unit: 'hour', unitDisplay: 'long' });
const dayDurationFormat = new Intl.NumberFormat('en', { style: 'unit', unit: 'day', unitDisplay: 'long' });

export function formatRunDuration(seconds: number): string {
	if (seconds < 30) {
		return 'less than 30 seconds';
	}
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) {
		return `~${minuteFormat.format(minutes)}`;
	}
	const hours = Math.round(seconds / 3600);
	return hours < 24 ? `~${hourFormat.format(hours)}` : `~${dayDurationFormat.format(Math.round(seconds / 86_400))}`;
}

export const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

export function fileCounts(run: Run): string {
	if (run.logs.length === 1 && run.videos.length === 0) {
		return '';
	}
	return [count(run.logs.length, 'log'), count(run.videos.length, 'video')]
		.filter((text) => !text.startsWith('0 '))
		.join(', ');
}

const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const olderDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

export function recentRunDate(start: number): string {
	if (!start) {
		return 'No date';
	}
	return (new Date(start).getFullYear() === new Date().getFullYear() ? shortDate : olderDate).format(start);
}

const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** A video that isn't linked to a log only knows its day, from its `Unsorted` folder */
export const runTime = (run: Run) =>
	run.logs.length === 0 || run.start === 0 ? undefined : timeFormat.format(run.start);
export const runMatchCode = (run: Run) => runMatchLabel(run)?.split(' ').at(-1);

export function runName(run: Run) {
	const code = runMatchCode(run);
	if (code !== undefined) {
		return run.event === undefined ? code : `${code} ${run.event}`;
	}
	return runTime(run) ?? run.logs[0]?.name ?? run.videos[0]?.camera ?? '';
}
