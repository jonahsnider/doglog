// Opens a run's logs as sources, see the log-storage spec's open a run, missing files, and run details
import { createElement } from 'react';
import { toastManager } from '@/components/toast';
import { openLogPath } from '@/data/open-log';
import { openLog } from '@/data/source';
import { createStorage } from '@/storage/client';
import { queueChanges } from '@/storage/cloud-runs';
import { logDetails, summarizeLog } from '@/storage/run-details';
import { DownloadedSize } from '@/storage/downloaded-size';
import { teamStorageStore } from '@/storage/team-storage';
import type { Run } from '@/sync/runs';

/** Save the details of a run Cloud doesn't have yet, ex. one another tool uploaded, from its downloaded robot log */
export async function saveDetails(run: Run, name: string, contents: ArrayBuffer): Promise<void> {
	if (run.id === undefined || run.duration !== undefined || logDetails(name, undefined) === undefined) {
		return;
	}
	try {
		// A copy, since opening the log takes the contents
		const details = logDetails(name, await summarizeLog(contents.slice(0)));
		if (details) {
			queueChanges([{ type: 'details', run: { id: run.id }, details }]);
		}
	} catch {
		// Worked out the next time it's opened
	}
}

/**
 * Open a run's logs in order, from the sync folder when they're on this computer, otherwise straight from storage
 * without saving them or adding them to recent logs. Downloads show their progress in a toast. Logs missing from
 * storage are named instead.
 */
export async function openRun(run: Run): Promise<void> {
	const team = teamStorageStore.get();
	const storage = team ? createStorage(team.connection) : undefined;
	const missing = run.logs.filter((log) => log.path === undefined && log.missing === true);
	if (missing.length > 0) {
		toastManager.add({
			type: 'error',
			title: `${missing.length === 1 ? 'A log is' : `${missing.length} logs are`} missing from your team’s storage`,
			description: missing.map((log) => log.name).join(', '),
		});
	}
	const downloads = storage
		? run.logs.filter((log) => log.path === undefined && log.stored !== undefined && log.missing !== true)
		: [];
	const total = downloads.reduce((sum, log) => sum + log.size, 0);
	// Like the update toast, the ellipsis goes once there's progress to show
	const title = `Downloading ${run.match ?? 'run'}`;
	const toast = downloads.length > 0 ? toastManager.add({ type: 'loading', title: `${title}…` }) : undefined;
	let downloaded = 0;
	let shownPercent: number | undefined;
	// Only storage that reports what it's read shows a bar, and only when the percent changes
	const showProgress = (read: number) => {
		const value = downloaded + read;
		const percent = Math.floor((value / Math.max(total, 1)) * 100);
		if (toast !== undefined && percent !== shownPercent) {
			shownPercent = percent;
			toastManager.update(toast, {
				type: 'loading',
				title,
				description: createElement(DownloadedSize, { value, max: total }),
				progress: { value, max: total },
			});
		}
	};
	try {
		for (const log of run.logs) {
			if (log.path !== undefined) {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Opened in order, so the first log is the time base
				await openLogPath(log.path); // oxlint-disable-line no-await-in-loop
				continue;
			}
			if (log.stored === undefined || log.missing === true || !storage) {
				continue;
			}
			try {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Same as above
				const contents = await storage.read(log.stored, showProgress); // oxlint-disable-line no-await-in-loop
				downloaded += log.size;
				void saveDetails(run, log.name, contents);
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Same as above
				await openLog({ name: log.name, contents }); // oxlint-disable-line no-await-in-loop
			} catch (error) {
				toastManager.add({ type: 'error', title: `Couldn't open ${log.name}`, description: String(error) });
			}
		}
	} finally {
		if (toast !== undefined) {
			toastManager.close(toast);
		}
	}
}
