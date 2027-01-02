// Saves runs' logs from the team's storage for viewing offline, see the log-storage spec's save runs to this computer
import { groupBy } from '@/lib/group-by';
import { runMatchLabel } from '@/sync/format';
import { writeFile } from '@tauri-apps/plugin-fs';
import { createElement } from 'react';
import { toastManager } from '@/components/toast';
import { downloadFile } from '@/lib/download-file';
import { createStorage } from '@/storage/client';
import { canReach } from '@/storage/listing';
import { thisDevice } from '@/storage/runs';
import { saveDetails } from '@/storage/open-run';
import { DownloadedSize } from '@/storage/downloaded-size';
import { teamStorageStore } from '@/storage/team-storage';
import { parseLogName } from '@doglog/logs/names';
import type { Run, RunLog } from '@/sync/runs';
import { saveToSyncFolder } from '@/sync/sync';

/**
 * A run's logs in storage that aren't on this computer. The desktop app only saves logs with names sync recognizes, since
 * the sync folder only shows those.
 */
export const savableLogs = (run: Run): RunLog[] =>
	run.logs.filter(
		(log) =>
			log.stored !== undefined &&
			log.path === undefined &&
			log.missing !== true &&
			(!STUDIO_NATIVE || parseLogName(log.name) !== undefined),
	);

let saving = false;

/** Keep a log by downloading it in the browser */
const download = (name: string) => (contents: ArrayBuffer) => {
	downloadFile(new Blob([contents]), name);
	return Promise.resolve();
};

/**
 * Save runs' logs to the sync folder in the desktop app, or download them in the web app, one at a time. A toast shows
 * the progress and can stop it.
 */
export async function saveRuns(runs: readonly Run[]): Promise<void> {
	const team = teamStorageStore.get();
	const todo = runs.flatMap((run) => savableLogs(run).map((log) => ({ run, log })));
	if (!team || todo.length === 0 || saving) {
		return;
	}
	if (!canReach(team.connection)) {
		toastManager.add({ type: 'error', title: 'Your team’s storage needs the desktop app' });
		return;
	}
	saving = true;
	const storage = createStorage(team.connection);
	const controller = new AbortController();
	const total = todo.reduce((sum, { log }) => sum + log.size, 0);
	const toast = toastManager.add({ type: 'loading', title: 'Saving…' });
	const failed: string[] = [];
	let downloaded = 0;

	/** Download one log and keep it, returns whether to keep going */
	const save = async ({ run, log }: (typeof todo)[number], keep: (contents: ArrayBuffer) => Promise<void>) => {
		const show = (read: number) =>
			toastManager.update(toast, {
				type: 'loading',
				title: `Saving ${runMatchLabel(run) ?? log.name}`,
				description: createElement(DownloadedSize, { value: downloaded + read, max: total }),
				progress: { value: downloaded + read, max: total },
				actionProps: { children: 'Stop', onClick: () => controller.abort() },
			});
		show(0);
		try {
			const contents = await storage.read(log.stored!, show);
			void saveDetails(run, log.name, contents);
			await keep(contents);
		} catch {
			failed.push(log.name);
		}
		downloaded += log.size;
		return !controller.signal.aborted;
	};

	let overLimit: string[] = [];
	try {
		if (STUDIO_NATIVE) {
			// The sync folder has only one destination per name. Never pick one of two team files arbitrarily.
			const byName = groupBy(todo, ({ log }) => log.name);
			for (const [name, items] of byName) {
				if (items.length > 1) {
					failed.push(name);
					byName.delete(name);
				}
			}
			if (byName.size > 0) {
				overLimit = await saveToSyncFolder(
					[...byName.values()].map((items) => items[0]!.log),
					(name, path) => save(byName.get(name)![0]!, (contents) => writeFile(path, new Uint8Array(contents))),
				);
			}
		} else {
			for (const item of todo) {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One at a time, so only one log is in memory
				const more = await save(item, download(item.log.name)); // oxlint-disable-line no-await-in-loop
				if (!more) {
					break;
				}
			}
		}
	} catch (error) {
		toastManager.add({ type: 'error', title: `Couldn’t save to ${thisDevice}`, description: String(error) });
	} finally {
		saving = false;
		toastManager.close(toast);
	}
	if (failed.length > 0) {
		toastManager.add({ type: 'error', title: `Couldn’t download ${failed.join(', ')}` });
	}
	if (overLimit.length > 0) {
		toastManager.add({
			type: 'error',
			title: `${overLimit.length === 1 ? 'A log doesn’t' : `${overLimit.length} logs don’t`} fit under the storage limit`,
			description: 'Raise the storage limit in Download settings to save older runs.',
		});
	}
}
