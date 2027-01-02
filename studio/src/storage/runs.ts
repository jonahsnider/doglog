import { largestByName } from '@doglog/logs/copies';
// The team's runs in Cloud, see the log-storage spec's runs and Cloud keeps the runs
import { groupBy } from '@/lib/group-by';
import { runLinkPathname } from '@/link-previews/log-link-preview';
import type { CloudRuns, ListedFile } from '@/storage/cloud-runs';
import { posterPath } from '@/storage/format';
import type { Listing } from '@/storage/listing';
import { runMetadata } from '@doglog/logs/metadata';
import { formatSize } from '@/sync/format';
import {
	type Run,
	type RunLog,
	type RunVideo,
	compareRunLogs,
	compareRunVideos,
	compareRuns,
	defaultRunLogs,
} from '@/sync/runs';

const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const nameOf = (path: string) => path.split('/').at(-1)!;

function runVideo(file: ListedFile, posters: ReadonlySet<string>): RunVideo {
	return {
		fileId: file.id,
		camera: file.camera ?? (file.path === undefined ? 'Video' : nameOf(file.path)),
		offset: file.offset ?? 0,
		file: file.path,
		youtube: file.youtube,
		// Without a listing, ex. in the web app with SFTP storage, posters can't be shown anyway
		poster: file.path !== undefined && posters.has(posterPath(file.path)) ? posterPath(file.path) : undefined,
		missing: file.missing,
	};
}

/** The team's runs in Cloud, newest first, with posters from the storage's listing */
export function cloudRuns(cloud: CloudRuns, listing: Listing | undefined): Run[] {
	const posters = new Set(listing?.files.map((file) => file.path));
	const filesByRun = groupBy(
		cloud.files.filter((file) => file.runId !== undefined),
		(file) => file.runId!,
	);
	const runs: Run[] = [];
	for (const info of cloud.runs) {
		const files = filesByRun.get(info.id) ?? [];
		const logs = files.filter((file) => file.kind === 'log' && file.path !== undefined);
		const videos = files
			.filter((file) => file.kind === 'video')
			.map((file) => runVideo(file, posters))
			.toSorted(compareRunVideos);
		const first = logs[0]?.path ?? videos[0]?.file;
		const folder = first === undefined ? '' : parentOf(first);
		const { start, match, kind, event, duration } = runMetadata(
			info,
			logs.map((log) => nameOf(log.path!)),
		);
		runs.push({
			id: info.id,
			folder,
			start: start === undefined ? (folderDate(folder) ?? 0) : Date.parse(start),
			match: match === undefined ? undefined : [event, match].filter(Boolean).join(' ').toUpperCase(),
			kind,
			event,
			logs: logs
				.map((log) => ({
					fileId: log.id,
					name: nameOf(log.path!),
					size: log.size ?? 0,
					stored: log.path,
					missing: log.missing,
				}))
				.toSorted(compareRunLogs),
			videos,
			duration,
		});
	}
	return runs.toSorted(compareRuns);
}

// A downloaded or local file only identifies a run when its name is unique across the team's runs.
export function runForLog(runs: readonly Run[], name: string, runId?: string): Run | undefined {
	if (runId !== undefined) {
		return runs.find((run) => run.id === runId);
	}
	let match: Run | undefined;
	for (const run of runs) {
		if (run.logs.some((log) => log.name === name)) {
			if (match) {
				return undefined;
			}
			match = run;
		}
	}
	return match;
}

/** The date in a run folder's path, ex. `2027/2027-03-13/14-02-04`, in the computer's time zone */
function folderDate(path: string): number | undefined {
	const match = /(\d{4})-(\d{2})-(\d{2})(?:\/(\d{2})-(\d{2})-(\d{2}))?/u.exec(path);
	if (!match) {
		return undefined;
	}
	const [year, month, day, hour, minute, second] = match.slice(1).map((part) => Number(part ?? 0));
	return new Date(year!, month! - 1, day, hour, minute, second).getTime();
}

/**
 * Runs from the sync folder and from storage together, newest first. A run on this computer whose logs are in storage
 * is one run, matched by log name, so a log moved in storage still matches. A log is uploaded when storage has a log with
 * its name and at least its size. Videos linked to a run whose logs aren't uploaded yet are in its folder.
 */
export function mergeRuns(local: readonly Run[], stored: readonly Run[], reachable = true): Run[] {
	const storedByLog = new Map<string, Run | null>();
	const videosByFolder = new Map<string, Run[]>();
	for (const run of stored) {
		for (const log of run.logs) {
			// Null marks a name that cannot identify a particular team file.
			storedByLog.set(log.name, storedByLog.has(log.name) ? null : run);
		}
		if (run.logs.length === 0 && run.folder !== '') {
			videosByFolder.set(run.folder, [...(videosByFolder.get(run.folder) ?? []), run]);
		}
	}

	const merged = new Map<Run, Run>(stored.map((run) => [run, { ...run, logs: [...run.logs] }]));
	const localOnly: Run[] = [];
	for (const run of local) {
		// A local run may span multiple team runs after someone reorganizes storage.
		const byRun = groupBy(largestByName(run.logs).values(), (log) => storedByLog.get(log.name));
		const ambiguous = byRun.get(null) ?? [];
		const unmatched = byRun.get(undefined) ?? [];
		byRun.delete(null);
		byRun.delete(undefined);
		for (const [match, logs] of byRun) {
			const target = merged.get(match!)!;
			for (const log of logs) {
				const index = target.logs.findIndex((other) => other.name === log.name);
				const storedLog = target.logs[index]!;
				if (reachable && storedLog.missing !== true && storedLog.size > log.size) {
					continue;
				}
				target.logs[index] = {
					...storedLog,
					path: log.path,
					size: log.size,
					stored: storedLog.size >= log.size ? storedLog.stored : undefined,
				};
			}
			if (byRun.size === 1) {
				target.logs.push(...unmatched);
				target.logs.sort(compareRunLogs);
			}
		}
		const remaining = byRun.size === 1 ? ambiguous : [...ambiguous, ...unmatched];
		if (remaining.length > 0) {
			const videoRuns = videosByFolder.get(run.folder) ?? [];
			for (const videoRun of videoRuns) {
				merged.delete(videoRun);
			}
			const videos = [...run.videos, ...videoRuns.flatMap((videoRun) => videoRun.videos)];
			localOnly.push({ ...run, logs: remaining.toSorted(compareRunLogs), videos: videos.toSorted(compareRunVideos) });
		}
	}
	return [...merged.values(), ...localOnly].toSorted(compareRuns);
}

/** A run's logs that can be opened, from this computer or storage */
export const openableLogs = (run: Run) =>
	run.logs.filter((log) => log.path !== undefined || (log.missing !== true && log.stored !== undefined));

/** A recent run can still open local copies while storage is offline, even ones marked missing in storage. */
export function recentRunLogs(run: Run, { reachable, all = false }: { reachable: boolean; all?: boolean }): RunLog[] {
	if (reachable) {
		return all ? openableLogs(run) : defaultRunLogs(run);
	}
	const logs = all ? run.logs : defaultRunLogs(run);
	return logs.filter((log) => log.path !== undefined);
}

/** What the apps call where synced logs are, ex. `Save to this computer` */
export const thisDevice = 'this computer';

/** Whether the logs opening a run opens are on this computer, so it opens without storage, see the runs table */
export const isOnThisComputer = (run: Run) =>
	defaultRunLogs(run).every((log) => log.path !== undefined || log.missing === true);

/** Where a log opens from in the desktop app, and its size, ex. `In Cloud, 412 MB` */
export const logLocation = (log: RunLog) =>
	STUDIO_NATIVE
		? `${log.path === undefined ? 'In Cloud' : `On ${thisDevice}`}, ${formatSize(log.size)}`
		: formatSize(log.size);

/** Whether every log of a run is in storage */
export const isUploaded = (run: Run) => run.logs.every((log) => log.stored !== undefined && log.missing !== true);

/** The run's files Cloud has that storage doesn't, see the log-storage spec's missing files */
export const missingFiles = (run: Run) => [
	...run.logs.filter((log) => log.missing === true),
	...run.videos.filter((video) => video.missing === true),
];

const pad = (n: number) => String(n).padStart(2, '0');

/** What a run's link ends with, its match or start time, ex. `CAPH-Q18` or `2027-03-13_14-02-04` */
function runLinkLabel(run: Run): string {
	if (run.match !== undefined) {
		return run.match.replaceAll(' ', '-');
	}
	const date = new Date(run.start);
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(
		date.getMinutes(),
	)}-${pad(date.getSeconds())}`;
}

/** The path of a run's link on Studio's site, `undefined` for runs that aren't in Cloud */
export const runPathname = (run: Run) =>
	run.id === undefined ? undefined : runLinkPathname(run.id, runLinkLabel(run));

/** Kinds of runs to filter by */
export const runKinds: { value: Run['kind']; label: string }[] = [
	{ value: 'qualification', label: 'Qualification' },
	{ value: 'elimination', label: 'Elimination' },
	{ value: 'practice', label: 'Practice match' },
	{ value: 'other', label: 'Other' },
];

/** Each opened run's logs that aren't open, by the ID of the run's last log in `sources`, which they're shown below */
export function otherRunLogs(
	sources: readonly { id: string; fileName: string; run?: Run | undefined }[],
	runs: readonly Run[],
): Map<string, { run: Run; logs: RunLog[] }> {
	const open = new Set<string>();
	const paths = new Set<string>();
	const lastOfRun = new Map<string | Run, { run: Run; id: string }>();
	for (const source of sources) {
		const path = source.run?.logs.find((log) => log.name === source.fileName)?.stored;
		if (path === undefined) {
			open.add(source.fileName);
		} else {
			paths.add(path);
		}
		// A file can open before Cloud has sent its run.
		const fetched =
			path !== undefined && source.run?.id === undefined
				? runs.find((candidate) => candidate.logs.some((log) => log.stored === path))
				: undefined;
		const run = fetched ?? source.run ?? runForLog(runs, source.fileName);
		if (run) {
			lastOfRun.set(run.id ?? run, { run, id: source.id });
		}
	}
	return new Map(
		[...lastOfRun.values()].map(({ run, id }) => [
			id,
			{
				run,
				logs: openableLogs(run).filter(
					(log) => !open.has(log.name) && (log.stored === undefined || !paths.has(log.stored)),
				),
			},
		]),
	);
}
