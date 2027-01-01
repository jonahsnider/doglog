import { runMatchLabel, runName } from '@/sync/format';
import type { Run } from '@/sync/runs';

const dayFormat = new Intl.DateTimeFormat(undefined, {
	weekday: 'long',
	month: 'long',
	day: 'numeric',
	year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

/** Include the paths matched by Cloud so a folder-only search still finds the runs it fetched. */
export function runSearchText(run: Run, section: string, extra?: string) {
	const date =
		run.start === 0 ? [] : [dayFormat.format(run.start), shortDate.format(run.start), timeFormat.format(run.start)];
	return [
		section,
		run.match,
		runMatchLabel(run),
		runName(run),
		run.event,
		extra,
		...date,
		...run.logs.map((log) => log.stored ?? log.name),
		...run.videos.map((video) => video.file),
	]
		.filter((part) => part !== undefined)
		.join(' ');
}
