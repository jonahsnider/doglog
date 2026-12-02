// Opens a run's logs as sources, see the log-storage spec's open a run
import { createElement } from 'react';
import { toastManager } from '@/components/toast';
import { openLogPath } from '@/data/open-log';
import { openLog } from '@/data/source';
import { createStorage } from '@/storage/client';
import { DownloadedSize } from '@/storage/downloaded-size';
import { teamStorageStore } from '@/storage/team-storage';
import type { Run } from '@/sync/runs';

/**
 * Open a run's logs in order, from the sync folder when they're on this computer, otherwise straight from storage
 * without saving them or adding them to recent logs. Downloads show their progress in a toast.
 */
export async function openRun(run: Run): Promise<void> {
	const team = teamStorageStore.get();
	const storage = team ? createStorage(team.connection) : undefined;
	const downloads = storage ? run.logs.filter((log) => log.path === undefined && log.stored !== undefined) : [];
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
			if (log.stored === undefined || !storage) {
				continue;
			}
			try {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Same as above
				const contents = await storage.read(log.stored, showProgress); // oxlint-disable-line no-await-in-loop
				downloaded += log.size;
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
