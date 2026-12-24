import { runMatchLabel } from '@/sync/format';
import { groupBy } from '@/lib/group-by';
import { logLinkTarget, runLinkTarget } from '@/link-previews/log-link-preview';
import { defaultRunLogs } from '@/sync/runs';
import { isLogFileName } from '@/storage/format';
import { cloudRuns, openableLogs } from '@/storage/runs';
import type { CloudRuns } from '@/storage/cloud-runs';

const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** Keep the same run order and file associations as the web runs table. */
export function runDays(data: CloudRuns) {
	const runs = cloudRuns(data, undefined).flatMap((run) => {
		const logs = openableLogs(run).flatMap(({ fileId, name, size, stored }) =>
			fileId && isLogFileName(name.toLowerCase()) ? [{ id: fileId, name, size, path: stored }] : [],
		);
		if (!run.id || logs.length === 0) {
			return [];
		}
		return [
			{
				id: run.id,
				day: run.start === 0 ? 'No date' : day.format(run.start),
				time: run.start === 0 ? null : time.format(run.start),
				match: runMatchLabel(run) ?? null,
				event: run.event ?? null,
				kind: run.kind,
				duration: run.duration ?? null,
				logs,
			},
		];
	});
	return [...groupBy(runs, (run) => run.day)].map(([date, items]) => ({ date, runs: items }));
}

export function linkedLogs(data: CloudRuns, pathname: string) {
	const run = runLinkTarget(pathname);
	if (run) {
		const found = cloudRuns(data, undefined).find((item) => item.id === run.id);
		return {
			ids: found
				? defaultRunLogs(found).flatMap((log) => (log.fileId && log.missing !== true ? [log.fileId] : []))
				: [],
		};
	}
	const path = logLinkTarget(pathname);
	if (path === undefined) {
		return { ids: [] };
	}
	const exact = data.files.find((file) => file.path === path);
	if (exact?.kind === 'log') {
		return { ids: exact.missing ? [] : [exact.id] };
	}
	const folder = exact ? path.split('/').slice(0, -1).join('/') : path;
	const ids = data.files.flatMap((file) =>
		file.kind === 'log' && !file.missing && file.path !== undefined && (!folder || file.path.startsWith(`${folder}/`))
			? [file.id]
			: [],
	);
	return { ids, folder };
}
