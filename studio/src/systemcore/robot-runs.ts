import { compareRuns, groupRuns, type Run, type RunLog } from '@/sync/runs';
import type { RobotFile } from './api';

export function robotRuns(files: readonly RobotFile[]) {
	const byLog = new Map<RunLog, RobotFile>(files.map((file) => [file, file]));
	const runs = groupRuns(files);
	const grouped = new Set(runs.flatMap((run) => run.logs));
	// A team can give a test run any name. Keep it visible after a rename.
	for (const file of files) {
		if (!grouped.has(file)) {
			runs.push({
				folder: JSON.stringify([file.volume, file.name]),
				start: file.modified,
				match: undefined,
				event: undefined,
				kind: 'other',
				logs: [file],
				videos: [],
			});
		}
	}
	return {
		runs: runs.toSorted(compareRuns),
		file: (log: RunLog) => byLog.get(log)!,
		name: (run: Run) => (grouped.has(run.logs[0]!) ? undefined : run.logs[0]!.name),
	};
}
