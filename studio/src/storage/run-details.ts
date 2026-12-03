// Works out a run's details from its logs, see the log-storage spec's run details
import { teamDefaultsStore } from '@/cloud/session';
import { settingsStore } from '@/settings';
import type { Change } from '@/storage/cloud-runs';
import { isoWithOffset } from '@/storage/format';
import type { LogSummary } from '@/storage/summary-worker';
import { parseLogName } from '@/sync/log-names';

/** Work out a log's duration and whether it has auto and teleop, off the main thread */
export function summarizeLog(contents: ArrayBuffer): Promise<LogSummary> {
	const worker = new Worker(new URL('./summary-worker.ts', import.meta.url), { type: 'module' });
	return new Promise<LogSummary>((resolve, reject) => {
		worker.addEventListener('message', ({ data }: MessageEvent<LogSummary | { error: string }>) => {
			if ('error' in data) {
				reject(new Error(data.error));
			} else {
				resolve(data);
			}
		});
		worker.addEventListener('error', (event) => reject(new Error(event.message)));
		worker.postMessage(contents, [contents]);
	}).finally(() => worker.terminate());
}

function teamNumber(): number | undefined {
	const target = settingsStore.get().robotTarget.trim();
	return /^\d+$/u.test(target) ? Number(target) : (teamDefaultsStore.get()?.teamNumber ?? undefined);
}

/**
 * What a robot log says about its run: what its name says and, with a summary, what's in it. `undefined` for HOOT logs
 * and the later parts of a split log, which don't describe the whole run.
 */
export function logDetails(
	name: string,
	summary: LogSummary | undefined,
): Extract<Change, { type: 'details' }>['details'] | undefined {
	const parsed = parseLogName(name);
	if (!parsed || parsed.canBus !== undefined || parsed.part !== undefined) {
		return undefined;
	}
	const matchParts = parsed.match?.label.split(' ');
	const match = matchParts?.pop();
	const event = matchParts !== undefined && matchParts.length > 0 ? matchParts.join(' ') : parsed.event;
	return { start: isoWithOffset(parsed.date), event, match, team: teamNumber(), ...summary };
}
