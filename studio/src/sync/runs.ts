import { groupRecordings } from '@doglog/logs/groups';
import { type MatchType, compareLogNames, isRobotLog, parseLogName } from '@doglog/logs/names';
import type { BoardLog } from '@/sync/sync-board';
import type { Id } from '../../../cloud/convex/_generated/dataModel';

/** A log file in a run */
export interface RunLog {
	name: string;
	size: number;
	/** Absolute path in the sync folder, when it's on this computer */
	path?: string;
	/** Path in the team's storage, when it's uploaded */
	stored?: string;
	/** The log's ID in Cloud, when Cloud has it */
	fileId?: Id<'runFiles'>;
	/** Whether Cloud has the log but storage doesn't, see the log-storage spec's missing files */
	missing?: boolean;
}

/** A video of a run in Cloud, see the log-storage spec's videos */
export interface RunVideo {
	/** The video's ID in Cloud */
	fileId?: Id<'runFiles'>;
	/** Ex. Stands */
	camera: string;
	/** Seconds, a moment in the video is the moment in the run's log plus the offset */
	offset: number;
	/** Path of the video file in storage, `undefined` for a YouTube video */
	file?: string;
	youtube?: string;
	/** Path of a frame from the video in storage */
	poster?: string;
	/** Whether Cloud has the video but storage doesn't */
	missing?: boolean;
}

/** Logs from one run of robot code and its videos, with what Studio can tell about it without reading them */
export interface Run {
	/** The run's ID in Cloud, `undefined` for a run that's only on this computer */
	id?: Id<'runs'>;
	/**
	 * The folder of the run's first log, or of its video when it has no logs, relative to the sync folder or the storage's
	 * root folder.
	 */
	folder: string;
	/** The group of a local recording, independent of the folder used to store it. */
	group?: string;
	/** When the earliest log started, in milliseconds since the Unix epoch, `0` when nothing says */
	start: number;
	/** Ex. `CAPH Q12`, `undefined` for runs outside a match */
	match: string | undefined;
	kind: MatchType | 'other';
	/** The event, from the match or a log from the field outside a match */
	event: string | undefined;
	/** Robot logs first, then supplementary logs, each in name order */
	logs: RunLog[];
	videos: RunVideo[];
	/** Seconds, when Cloud has the run's details */
	duration?: number;
}

export const runId = (run: Run) => run.id ?? `local:${run.group ?? run.folder}`;

/** Order a run's logs, robot logs first, then supplementary logs, each in name order */
export const compareRunLogs = (a: { name: string }, b: { name: string }) =>
	Number(isRobotLog(b.name)) - Number(isRobotLog(a.name)) || compareLogNames(a.name, b.name);

/**
 * The logs opening a run opens, see the log-storage spec's open a run: its robot logs, or every log when none of its
 * robot logs are in storage or on this computer
 */
export function defaultRunLogs(run: Run): RunLog[] {
	const robotLogs = run.logs.filter((log) => isRobotLog(log.name));
	return robotLogs.some((log) => log.path !== undefined || log.missing !== true) ? robotLogs : run.logs;
}

/** Order videos by camera, then a camera's clips by when they start */
export const compareRunVideos = (a: RunVideo, b: RunVideo) => a.camera.localeCompare(b.camera) || b.offset - a.offset;

const sortKey = (run: Run) => (run.start === 0 ? Number.POSITIVE_INFINITY : run.start);

/** Order runs newest first, with runs that don't have a date before the rest so they aren't buried */
export const compareRuns = (a: Run, b: Run) => sortKey(b) - sortKey(a) || b.folder.localeCompare(a.folder);

/** Group logs into runs by match or start time, newest first. Logs whose names aren't recognized are left out. */
export function groupRuns(logs: readonly RunLog[]): Run[] {
	const groups = groupRecordings(logs.map((log) => log.name));
	const runs = new Map<string, Run>();
	for (const log of logs) {
		const group = groups.get(log.name);
		const parsed = parseLogName(log.name);
		if (group === undefined || !parsed) {
			continue;
		}
		// A match's label starts with its event, when the field sent one
		const matchEvent = parsed.match?.label.split(' ').slice(0, -1).join(' ');
		const event = matchEvent === undefined || matchEvent === '' ? parsed.event : matchEvent;
		const run = runs.get(group.key) ?? {
			folder: group.folder,
			group: group.key,
			start: parsed.date.getTime(),
			match: parsed.match?.label,
			kind: parsed.match?.type ?? 'other',
			event,
			logs: [],
			videos: [],
		};
		run.start = Math.min(run.start, parsed.date.getTime());
		run.event ??= event;
		run.logs.push(log);
		runs.set(group.key, run);
	}

	for (const run of runs.values()) {
		run.logs.sort(compareRunLogs);
	}
	return [...runs.values()].toSorted(compareRuns);
}

/**
 * One square per run, with the run's logs added up, named after its first robot log.
 * Returns the squares and the names of each square's logs, by the square's name.
 */
export function runSquares(logs: readonly BoardLog[]): { squares: BoardLog[]; members: Map<string, string[]> } {
	const groups = groupRecordings(logs.map((log) => log.name));
	const byRun = new Map<string, BoardLog[]>();
	for (const log of logs) {
		const folder = groups.get(log.name)?.key ?? log.name;
		byRun.set(folder, [...(byRun.get(folder) ?? []), log]);
	}

	const members = new Map<string, string[]>();
	const squares = [...byRun.values()].map((runLogs): BoardLog => {
		const sorted = runLogs.toSorted(compareRunLogs);
		const has = (state: BoardLog['state']) => runLogs.some((log) => log.state === state);
		let state: BoardLog['state'] = 'synced';
		if (has('copying')) {
			state = 'copying';
		} else if (has('queued')) {
			state = 'queued';
		} else if (!has('synced')) {
			state = 'over-limit';
		}
		const { name } = sorted[0]!;
		members.set(
			name,
			sorted.map((log) => log.name),
		);
		return {
			name,
			date: Math.min(...runLogs.map((log) => log.date)),
			size: runLogs.reduce((sum, log) => sum + log.size, 0),
			saved: runLogs.reduce((sum, log) => sum + log.saved, 0),
			state,
		};
	});
	return { squares, members };
}
