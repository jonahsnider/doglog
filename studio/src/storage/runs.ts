// The team's runs in Cloud, see the log-storage spec's runs and Cloud keeps the runs
import { groupBy } from '@/lib/group-by';
import { runLinkPathname } from '@/link-previews/log-link-preview';
import type { CloudRuns, ListedFile } from '@/storage/cloud-runs';
import { posterPath } from '@/storage/format';
import type { Listing } from '@/storage/listing';
import { type MatchType, parseRunLogName } from '@/sync/log-names';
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

const matchTypes: Record<string, MatchType> = { P: 'practice', Q: 'qualification', E: 'elimination' };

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
		const parsed = logs.map((log) => parseRunLogName(nameOf(log.path!)));
		const fromNames = parsed.flatMap((name) => (name ? [name.date.getTime()] : []));
		const fromDetails = info.start === undefined ? Number.NaN : Date.parse(info.start);
		const nameMatch = parsed.find((name) => name?.match)?.match;
		const detailsMatch =
			info.match === undefined ? undefined : [info.event, info.match].filter(Boolean).join(' ').toUpperCase();
		const match = detailsMatch ?? nameMatch?.label;
		const matchEvent = match?.split(' ').slice(0, -1).join(' ');
		// Log names say when the run started, a date in the path is only for runs without one, ex. videos
		const fromPath = folderDate(folder) ?? Number.POSITIVE_INFINITY;
		const fromLogs = fromNames.length > 0 ? Math.min(...fromNames) : fromPath;
		const start = Number.isNaN(fromDetails) ? fromLogs : fromDetails;
		// Older parsers read negative timestamps as unsigned 64-bit microseconds. A duration outside the signed
		// timestamp range is missing, so it can be filled in again from the log.
		const duration = info.duration !== undefined && info.duration < 2 ** 63 / 1_000_000 ? info.duration : undefined;
		runs.push({
			id: info.id,
			folder,
			start: Number.isFinite(start) ? start : 0,
			match,
			kind: (match === undefined ? undefined : matchTypes[match.split(' ').at(-1)![0]!]) ?? 'other',
			event:
				info.event ??
				(matchEvent === '' ? undefined : matchEvent) ??
				parsed.find((name) => name?.event !== undefined)?.event,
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
export function mergeRuns(local: readonly Run[], stored: readonly Run[]): Run[] {
	const storedByLog = new Map<string, Run>();
	const videosByFolder = new Map<string, Run[]>();
	for (const run of stored) {
		for (const log of run.logs) {
			storedByLog.set(log.name, run);
		}
		if (run.logs.length === 0 && run.folder !== '') {
			videosByFolder.set(run.folder, [...(videosByFolder.get(run.folder) ?? []), run]);
		}
	}

	const merged = new Map<Run, Run>(stored.map((run) => [run, { ...run, logs: [...run.logs] }]));
	const localOnly: Run[] = [];
	for (const run of local) {
		const match = run.logs.map((log) => storedByLog.get(log.name)).find(Boolean);
		if (!match) {
			const videoRuns = videosByFolder.get(run.folder) ?? [];
			for (const videoRun of videoRuns) {
				merged.delete(videoRun);
			}
			const videos = [...run.videos, ...videoRuns.flatMap((videoRun) => videoRun.videos)];
			localOnly.push({ ...run, videos: videos.toSorted(compareRunVideos) });
			continue;
		}
		const target = merged.get(match)!;
		for (const log of run.logs) {
			const index = target.logs.findIndex((storedLog) => storedLog.name === log.name);
			const storedLog = target.logs[index];
			if (storedLog) {
				// The bigger copy is kept, see the log-sync spec's upload synced logs
				target.logs[index] = {
					...storedLog,
					path: log.path,
					size: Math.max(log.size, storedLog.size),
					stored: storedLog.size >= log.size ? storedLog.stored : undefined,
				};
			} else {
				target.logs.push(log);
			}
		}
		target.logs.sort(compareRunLogs);
	}
	return [...merged.values(), ...localOnly].toSorted(compareRuns);
}

/** A run's logs that can be opened, from this computer or storage */
export const openableLogs = (run: Run) =>
	run.logs.filter((log) => log.missing !== true && (log.path !== undefined || log.stored !== undefined));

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
export const isUploaded = (run: Run) => run.logs.every((log) => log.stored !== undefined);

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
