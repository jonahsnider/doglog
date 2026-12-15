// Opens a run's logs as sources, see the log-storage spec's open a run, missing files, and run details
import { runMatchLabel } from '@/sync/format';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { writeFile } from '@tauri-apps/plugin-fs';
import { createElement } from 'react';
import { toastManager } from '@/components/toast';
import { openLogPath } from '@/data/open-log';
import { type LogSource, type Source, openPendingLog } from '@/data/source';
import { type StorageClient, createStorage } from '@/storage/client';
import { queueChanges } from '@/storage/cloud-runs';
import { logDetails, summarizeLog } from '@/storage/run-details';
import { DownloadedSize } from '@/storage/downloaded-size';
import { openableLogs } from '@/storage/runs';
import { teamStorageStore } from '@/storage/team-storage';
import { type Run, type RunLog, defaultRunLogs } from '@/sync/runs';
import { saveToSyncFolder } from '@/sync/sync';

/** The run each log opened from a run is from, by log name, so the source list can offer the run's other logs */
const openedRunsStore = createAtom<ReadonlyMap<string, Run>>(new Map());

/** Each opened run's logs that aren't open, by the ID of the run's last log in `sources`, which they're shown below */
export function useMoreRunLogs(sources: readonly Source[]): Map<string, { run: Run; logs: RunLog[] }> {
	const openedRuns = useSelector(openedRunsStore);
	const logSources = sources.filter((source): source is LogSource => source.type === 'log');
	const open = new Set(logSources.map((source) => source.fileName));
	const lastOfRun = new Map<Run, string>();
	for (const source of logSources) {
		const run = openedRuns.get(source.fileName);
		if (run) {
			lastOfRun.set(run, source.id);
		}
	}
	return new Map(
		[...lastOfRun].map(([run, id]) => [id, { run, logs: openableLogs(run).filter((log) => !open.has(log.name)) }]),
	);
}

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

/** A run's log that's downloading from storage, already shown in the sources, see `openPendingLog()` */
type Download = { log: RunLog; pending: NonNullable<ReturnType<typeof openPendingLog>> };

/**
 * Download logs from storage and load them as they arrive, with their progress in a toast. The desktop app keeps them in
 * the sync folder, where they count toward the storage limit like synced logs.
 */
async function downloadLogs(run: Run, downloads: readonly Download[], storage: StorageClient): Promise<void> {
	const total = downloads.reduce((sum, { log }) => sum + log.size, 0);
	// Like the update toast, the ellipsis goes once there's progress to show
	const title = `Downloading ${runMatchLabel(run) ?? 'run'}`;
	const toast = toastManager.add({ type: 'loading', title: `${title}…` });
	let downloaded = 0;
	let shownPercent: number | undefined;
	// Only storage that reports what it's read shows a bar, and only when the percent changes
	const showProgress = (read: number) => {
		const value = downloaded + read;
		const percent = Math.floor((value / Math.max(total, 1)) * 100);
		if (percent !== shownPercent) {
			shownPercent = percent;
			toastManager.update(toast, {
				type: 'loading',
				title,
				description: createElement(DownloadedSize, { value, max: total }),
				progress: { value, max: total },
			});
		}
	};
	const download = async ({ log }: Download) => {
		const contents = await storage.read(log.stored!, showProgress);
		downloaded += log.size;
		void saveDetails(run, log.name, contents);
		return contents;
	};
	const loaded = new Set<Download>();
	try {
		if (STUDIO_NATIVE) {
			try {
				await saveToSyncFolder(
					downloads.map(({ log }) => log),
					async (name, path) => {
						const item = downloads.find(({ log }) => log.name === name)!;
						const contents = await download(item);
						try {
							await writeFile(path, new Uint8Array(contents));
						} catch {
							// Still opened, just not kept
						}
						loaded.add(item);
						// Written first, since loading takes the contents
						await item.pending.load(contents);
						return true;
					},
				);
			} catch {
				// Ex. when the sync folder can't be read, the rest are downloaded below and say why they couldn't be
			}
		}
		// Logs over the storage limit, and every log in the web app, download without being kept
		for (const item of downloads.filter((it) => !loaded.has(it))) {
			try {
				// react-doctor-disable-next-line react-doctor/async-await-in-loop -- One at a time, like saving, so the first log loads soonest
				await item.pending.load(await download(item)); // oxlint-disable-line no-await-in-loop
			} catch (error) {
				item.pending.fail(String(error));
			}
		}
	} finally {
		toastManager.close(toast);
	}
}

/**
 * Open a run's logs, its robot logs unless `logs` names others. Every log is added to the sources at once, in order,
 * loading. Logs on this computer open from the sync folder, the rest download from storage, see `downloadLogs()`. Logs
 * missing from storage are named instead.
 */
export async function openRun(run: Run, logs: readonly RunLog[] = defaultRunLogs(run)): Promise<void> {
	const team = teamStorageStore.get();
	const storage = team ? createStorage(team.connection) : undefined;
	openedRunsStore.set((opened) => new Map([...opened, ...run.logs.map((log) => [log.name, run] as const)]));
	const missing = logs.filter((log) => log.path === undefined && log.missing === true);
	if (missing.length > 0) {
		toastManager.add({
			type: 'error',
			title: `${missing.length === 1 ? 'A log is' : `${missing.length} logs are`} missing from your team’s storage`,
			description: missing.map((log) => log.name).join(', '),
		});
	}
	const opening: Promise<unknown>[] = [];
	const downloads: Download[] = [];
	for (const log of logs) {
		if (log.path !== undefined) {
			// Adds the log before it's read
			opening.push(openLogPath(log.path));
		} else if (storage && log.stored !== undefined && log.missing !== true) {
			const pending = openPendingLog(log.name);
			if (pending) {
				downloads.push({ log, pending });
			}
		}
	}
	if (storage && downloads.length > 0) {
		opening.push(downloadLogs(run, downloads, storage));
	}
	await Promise.all(opening);
}
