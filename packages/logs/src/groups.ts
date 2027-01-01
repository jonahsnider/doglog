import { type LogName, parseRunLogName, isRobotLog } from './names.ts';
/** How far apart a supplementary log and a robot log from outside a match can start and still be from the same run */
const supplementaryWindowMs = 2 * 60 * 1000;

const pad = (n: number) => String(n).padStart(2, '0');

/** A run's folder for a log that isn't a supplementary log, ex. `2027/CAPH/Q12` or `2027/2027-03-13/14-02-04` */
function ownFolder({ date, match }: LogName): string {
	// Folders use the computer's time zone, so an evening practice is on the day it happened
	const season = date.getFullYear();
	const day = `${season}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
	if (match) {
		const parts = match.label.split(' ');
		const matchId = parts.pop()!;
		// The field doesn't always send an event name, ex. practice fields
		return parts.length > 0 ? `${season}/${parts.join(' ')}/${matchId}` : `${season}/${day}/${matchId}`;
	}
	return `${season}/${day}/${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
}

// Local wall time repeats when clocks go back. Use the robot timestamp for identity.
function runGroup(log: LogName) {
	const folder = ownFolder(log);
	const key = log.match ? folder : log.date.toISOString();
	return { key, folder };
}

/**
 * The group and folder of the run each log belongs to, relative to the sync folder or the storage's root folder, by log name.
 * Logs from a match are grouped by the match, a WPILib log split into several files stays together, and a supplementary log
 * from outside a match joins the robot log that started closest to it, within a couple of minutes.
 * Names that aren't logs are left out.
 */
export function groupRecordings(names: Iterable<string>) {
	const groups = new Map<string, { folder: string; key: string }>();
	const supplementaryLogs: [string, LogName][] = [];
	const robotLogs: LogName[] = [];
	for (const name of names) {
		const parsed = parseRunLogName(name);
		if (!parsed) {
			continue;
		}
		if (!isRobotLog(name) && !parsed.match) {
			supplementaryLogs.push([name, parsed]);
		} else {
			groups.set(name, runGroup(parsed));
			if (isRobotLog(name) && !parsed.match) {
				robotLogs.push(parsed);
			}
		}
	}

	for (const [name, supplementary] of supplementaryLogs) {
		let closest: LogName | undefined;
		for (const log of robotLogs) {
			const distance = Math.abs(log.date.getTime() - supplementary.date.getTime());
			if (
				distance <= supplementaryWindowMs &&
				(!closest || distance < Math.abs(closest.date.getTime() - supplementary.date.getTime()))
			) {
				closest = log;
			}
		}
		groups.set(name, runGroup(closest ?? supplementary));
	}
	return groups;
}

export function runFolders(names: Iterable<string>): Map<string, string> {
	return new Map(Array.from(groupRecordings(names), ([name, group]) => [name, group.folder]));
}
