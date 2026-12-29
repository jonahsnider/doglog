// Opens a run's logs as sources, see the log-storage spec's open a run, missing files, and run details
import { runMatchLabel } from '@/sync/format';
import { writeFile } from '@tauri-apps/plugin-fs';
import { createElement } from 'react';
import { toastManager } from '@/components/toast';
import { storedLogName } from './file-run';
import { getSources } from '@/data/source-store';
import { openLogPath } from '@/data/open-log';
import { type LogSource, type Source, openPendingLog } from '@/data/source';
import { type StorageClient, createStorage } from '@/storage/client';
import { hasLogParser, parsersReady } from '@/extensions/log-parsers';
import { isLogFileName } from '@/storage/format';
import { cachedListing } from '@/storage/listing';
import { queueChanges, useCloudRuns } from '@/storage/cloud-runs';
import { logDetails, summarizeLog } from '@/storage/run-details';
import { DownloadedSize } from '@/storage/downloaded-size';
import { cloudRuns, otherRunLogs } from '@/storage/runs';
import { teamStorageStore } from '@/storage/team-storage';
import { type Run, type RunLog, defaultRunLogs } from '@/sync/runs';
import { folderStore, saveToSyncFolder } from '@/sync/sync';

/** Each opened run's logs that aren't open, by the ID of the run's last log in `sources`, which they're shown below */
export function useMoreRunLogs(sources: readonly Source[]): Map<string, { run: Run; logs: RunLog[] }> {
	const cloud = useCloudRuns();
	const logSources = sources.filter((source): source is LogSource => source.type === 'log');
	const infer = logSources.some((source) => !source.run?.id);
	return otherRunLogs(logSources, infer && cloud ? cloudRuns(cloud, undefined) : []);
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

/**
 * Whether a downloaded log can be kept in the sync folder. It tracks logs by name, so a log that shares its name with
 * another one would replace it, or be opened in its place later.
 */
function canKeep(log: RunLog): boolean {
	const name = log.stored!.split('/').at(-1)!;
	return (
		log.name === name &&
		!name.includes('\\') &&
		isLogFileName(name) &&
		folderStore.get()?.logs.some((saved) => saved.name === name) !== true &&
		cachedListing()?.files.some((file) => file.path !== log.stored && file.path.split('/').at(-1) === name) !== true
	);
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
	const openDownload = async (item: Download) => {
		const { log, pending } = item;
		if (storage.stream && hasLogParser(log.name)) {
			const controller = new AbortController();
			const stream = await storage.stream(log.stored!, controller.signal);
			let read = 0;
			const counted = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
				transform(chunk, target) {
					read += chunk.length;
					showProgress(read);
					target.enqueue(chunk);
				},
			});
			pending.stream(counted.readable, log.size, () => controller.abort());
			try {
				await stream.pipeTo(counted.writable, { signal: controller.signal });
			} catch (error) {
				if (!controller.signal.aborted) {
					throw error;
				}
			}
			downloaded += log.size;
		} else {
			await pending.load(await download(item));
		}
	};
	const loaded = new Set<Download>();
	try {
		const cacheable = STUDIO_NATIVE ? downloads.filter(({ log }) => canKeep(log)) : [];
		if (STUDIO_NATIVE && cacheable.length > 0) {
			try {
				await saveToSyncFolder(
					cacheable.map(({ log }) => log),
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
				await openDownload(item); // oxlint-disable-line no-await-in-loop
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
	await parsersReady();
	const team = teamStorageStore.get();
	const storage = team ? createStorage(team.connection) : undefined;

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
			opening.push(openLogPath(log.path, undefined, run));
		} else if (storage && log.stored !== undefined && log.missing !== true) {
			const name = log.name.includes('/')
				? log.name
				: storedLogName(log.stored, cachedListing()?.files ?? [], getSources().logs);
			const sourceRun =
				name === log.name
					? run
					: { ...run, logs: run.logs.map((other) => (other.stored === log.stored ? { ...other, name } : other)) };
			const pending = openPendingLog(name, undefined, sourceRun);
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
