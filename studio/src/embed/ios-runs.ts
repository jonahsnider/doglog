import { runSectionFor } from '@/storage/run-section';
import { fileCounts, formatRunDuration, recentRunDate, runMatchLabel, runMatchCode } from '@/sync/format';
import { groupBy } from '@/lib/group-by';
import { logLinkTarget, runLinkTarget } from '@/link-previews/log-link-preview';
import { defaultRunLogs, groupRuns, type Run } from '@/sync/runs';
import { isLogFileName } from '@/storage/format';
import { cloudRuns, mergeRuns, openableLogs, recentRunLogs } from '@/storage/runs';
import type { CloudRuns } from '@/storage/cloud-runs';

const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

function runDetails(run: Run, section: string) {
	return {
		section,
		date: run.start === 0 ? 'No date' : day.format(run.start),
		time: run.start === 0 ? null : time.format(run.start),
		match: runMatchLabel(run) ?? null,
		event: run.event ?? null,
		matchCode: runMatchCode(run) ?? null,
		duration: run.duration ?? null,
		shortDate: recentRunDate(run.start),
		files: fileCounts(run),
		length: run.duration === undefined ? null : formatRunDuration(run.duration),
	};
}

export function recentRuns(
	local: readonly { name: string; path: string; size: number }[],
	data: CloudRuns | undefined,
) {
	const sectionFor = runSectionFor();
	const grouped = groupRuns(local);
	const runs = data ? mergeRuns(grouped, cloudRuns(data, undefined)) : grouped;
	return runs
		.toSorted((a, b) => b.start - a.start)
		.flatMap((run) => {
			const logs = recentRunLogs(run, { reachable: data !== undefined }).flatMap(
				({ fileId, name, size, path, missing }) => {
					const id = fileId ?? path;
					return id !== undefined && (path !== undefined || missing !== true) && isLogFileName(name.toLowerCase())
						? [{ id, name, size, localPath: path }]
						: [];
				},
			);
			return logs.length === 0
				? []
				: [
						{
							id: run.id ?? logs[0]!.id,
							...runDetails(run, sectionFor(run.start)),
							logs,
						},
					];
		});
}

/** Keep the same run order and file associations as the web runs table. */
export function runDays(data: CloudRuns) {
	const sectionFor = runSectionFor();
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
				...runDetails(run, sectionFor(run.start)),
				logs,
			},
		];
	});
	return [...groupBy(runs, (run) => run.section)].map(([date, items]) => ({ date, runs: items }));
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
