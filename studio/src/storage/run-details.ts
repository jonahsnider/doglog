// Works out a run's details from its logs, see the log-storage spec's run details
import { runMatchLabel } from '@/sync/format';
import { teamDefaultsStore } from '@/cloud/session';
import { toastManager } from '@/components/toast';
import { settingsStore } from '@/settings';
import { createStorage } from '@/storage/client';
import { type Change, queueChanges } from '@/storage/cloud-runs';
import { isoWithOffset } from '@/storage/format';
import type { LogSummary } from '@/storage/summary-worker';
import { teamStorageStore } from '@/storage/team-storage';
import { isVendorLog, parseLogName } from '@doglog/logs/names';
import type { Run, RunLog } from '@/sync/runs';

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
 * What a robot log says about its run: what its name says and, with a summary, what's in it. `undefined` for vendor logs
 * and the later parts of a split log, which don't describe the whole run.
 */
export function logDetails(
	name: string,
	summary: LogSummary | undefined,
): Extract<Change, { type: 'details' }>['details'] | undefined {
	const parsed = parseLogName(name);
	if (!parsed || isVendorLog(name) || parsed.part !== undefined) {
		return undefined;
	}
	const matchParts = parsed.match?.label.split(' ');
	const match = matchParts?.pop();
	const event = matchParts !== undefined && matchParts.length > 0 ? matchParts.join(' ') : parsed.event;
	return { start: isoWithOffset(parsed.date), event, match, team: teamNumber(), ...summary };
}

/** The robot log in storage that a run in Cloud without details gets them from, `undefined` when it has them */
export const detailsLog = (run: Run): RunLog | undefined =>
	run.id === undefined || run.duration !== undefined
		? undefined
		: run.logs.find(
				(log) => log.stored !== undefined && log.missing !== true && logDetails(log.name, undefined) !== undefined,
			);

let filling = false;

/**
 * Work out the details of runs Cloud doesn't have them for, ex. ones another tool uploaded, by downloading their robot
 * logs one at a time without saving them. A toast shows the progress and can stop it.
 */
export async function fillDetails(runs: readonly Run[]): Promise<void> {
	const team = teamStorageStore.get();
	const todo = runs.flatMap((run) => {
		const log = detailsLog(run);
		return log ? [{ run, log }] : [];
	});
	if (!team || todo.length === 0 || filling) {
		return;
	}
	const storage = createStorage(team.connection);
	const controller = new AbortController();
	filling = true;
	const toast = toastManager.add({ type: 'loading', title: 'Filling in details…' });
	const failed: string[] = [];
	let done = 0;
	try {
		for (const { run, log } of todo) {
			if (controller.signal.aborted) {
				break;
			}
			toastManager.update(toast, {
				type: 'loading',
				title: `Filling in details for ${runMatchLabel(run) ?? log.name}`,
				description: `${done + 1} of ${todo.length} runs`,
				progress: { value: done, max: todo.length },
				actionProps: { children: 'Stop', onClick: () => controller.abort() },
			});
			try {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One at a time, so only one log is in memory
				const summary = await summarizeLog(await storage.read(log.stored!)); // oxlint-disable-line no-await-in-loop
				const details = logDetails(log.name, summary);
				if (details) {
					queueChanges([{ type: 'details', run: { id: run.id! }, details }]);
				}
			} catch {
				failed.push(runMatchLabel(run) ?? log.name);
			}
			done++;
		}
	} finally {
		filling = false;
		toastManager.close(toast);
	}
	const filled = done - failed.length;
	if (failed.length > 0) {
		toastManager.add({
			type: 'error',
			title: `Couldn’t fill in details for ${failed.length === 1 ? 'a run' : `${failed.length} runs`}`,
			description: failed.join(', '),
		});
	}
	if (filled > 0) {
		toastManager.add({
			type: 'success',
			title: `Filled in details for ${filled === 1 ? 'a run' : `${filled} runs`}`,
		});
	}
}
