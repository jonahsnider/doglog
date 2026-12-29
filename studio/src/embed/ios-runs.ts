import { runSectionFor } from '@/storage/run-section';
import {
	count,
	fileCounts,
	formatRunDuration,
	formatSize,
	recentRunDate,
	runMatchLabel,
	runMatchCode,
} from '@/sync/format';
import { groupBy } from '@/lib/group-by';
import { logLinkTarget, runLinkTarget } from '@/link-previews/log-link-preview';
import { defaultRunLogs, groupRuns, type Run, type RunLog } from '@/sync/runs';
import { isLogFileName } from '@/storage/format';
import { cloudRuns, mergeRuns, openableLogs, otherRunLogs, recentRunLogs, runPathname } from '@/storage/runs';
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

function countBy(logs: readonly { name: string }[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const { name } of logs) {
		counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	return counts;
}

export function recentRuns(
	local: readonly { name: string; path: string; size: number }[],
	data: CloudRuns | undefined,
) {
	const sectionFor = runSectionFor();
	const stored = data ? cloudRuns(data, undefined) : [];
	const names = countBy(stored.flatMap((run) => run.logs));
	// Local copies are matched to team logs by name, which doesn't say which one it is when several have it
	const isUnclear = (log: { name: string }) => (names.get(log.name) ?? 0) > 1;
	const runs = [
		...mergeRuns(groupRuns(local.filter((log) => !isUnclear(log))), stored),
		...groupRuns(local.filter((log) => isUnclear(log))),
	];
	return runs
		.toSorted((a, b) => b.start - a.start)
		.flatMap((run) => {
			const logs = recentRunLogs(run, { reachable: data !== undefined }).flatMap(
				({ fileId, name, size, path, stored: teamPath, missing }) => {
					const id = fileId ?? path;
					return id !== undefined && (path !== undefined || missing !== true) && isLogFileName(name.toLowerCase())
						? [{ id, name, size, path: teamPath, localPath: path }]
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

/** Logs in storage that the native apps can open */
const nativeLogs = (logs: readonly RunLog[]) =>
	logs.flatMap(({ fileId, name, size, stored }) =>
		fileId && isLogFileName(name.toLowerCase()) ? [{ id: fileId, name, size, path: stored }] : [],
	);

/** Keep the same run order and file associations as the web runs table. */
export function runDays(data: CloudRuns) {
	const sectionFor = runSectionFor();
	const runs = cloudRuns(data, undefined).flatMap((run) => {
		const logs = nativeLogs(openableLogs(run));
		if (!run.id || logs.length === 0) {
			return [];
		}
		return [
			{
				id: run.id,
				...runDetails(run, sectionFor(run.start)),
				kind: run.kind,
				link: `https://doglog.studio${runPathname(run)}`,
				logs,
				/** The logs opening the run opens */
				defaultLogs: nativeLogs(defaultRunLogs(run).filter((log) => log.missing !== true)).map((log) => log.id),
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

/**
 * Logs to offer below each opened run's last open log. `fileId` is set on sources opened from team storage, others match
 * a team log by their name when only one has it.
 */
export function moreLogs(
	data: CloudRuns,
	sources: readonly { id: string; fileName: string; fileId?: string | null }[],
) {
	const runs = cloudRuns(data, undefined);
	const teamLogs = runs.flatMap((run) => run.logs.map((log) => ({ run, log })));
	const opened = sources.flatMap(({ id, fileName, fileId }) => {
		const [match, ...others] = teamLogs.filter(({ log }) =>
			typeof fileId === 'string' ? log.fileId === fileId : log.name === fileName,
		);
		if (match?.log.stored === undefined || others.length > 0) {
			return [];
		}
		// Named by its path, since a run can have several logs with the same name
		const log = { ...match.log, name: match.log.stored };
		const run = { ...match.run, logs: match.run.logs.map((other) => (other === match.log ? log : other)) };
		return [{ id, fileName: log.name, run }];
	});
	return [...otherRunLogs(opened, runs)].flatMap(([source, { run, logs: others }]) => {
		const logs = nativeLogs(others);
		if (!run.id || logs.length === 0) {
			return [];
		}
		const size = formatSize(logs.reduce((sum, log) => sum + log.size, 0));
		return [
			{
				source,
				run: run.id,
				title: count(logs.length, 'more log'),
				detail: `From ${runMatchLabel(run) ?? 'this run'}, ${size}`,
				logs,
			},
		];
	});
}
