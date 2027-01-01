import { largestByName } from '@doglog/logs/copies';
import { join } from '@tauri-apps/api/path';
import { useEffect, useState } from 'react';
import { type Run, groupRuns } from '@/sync/runs';
import type { BoardLog } from '@/sync/sync-board';
import { type SyncFolder, usePlannedLogs, useSyncFolder, useSyncStatus } from '@/sync/sync';
import { useSyncSettings } from '@/sync/sync-settings';

const dayMs = 24 * 60 * 60 * 1000;

async function syncedRuns(folder: SyncFolder, unfinished: ReadonlySet<string>): Promise<Run[]> {
	const logs = [...largestByName(folder.logs).values()].filter((log) => !unfinished.has(log.name));
	return groupRuns(
		await Promise.all(
			logs.map(async (log) => ({ name: log.name, size: log.size, path: await join(folder.path, log.dir, log.name) })),
		),
	);
}

export function useSyncedRuns() {
	const status = useSyncStatus();
	const { days, enabled, started, demo } = useSyncSettings();
	const planned = usePlannedLogs();
	const folder = useSyncFolder();
	const saved = largestByName(folder?.logs ?? []);
	const since = planned.at - days * dayMs;
	const boardLogs = planned.logs
		.filter((log) => log.date >= since)
		.map((log): BoardLog => {
			const copying = status.type === 'syncing' && status.file === log.name;
			const savedBytes = copying ? status.fileSaved : (saved.get(log.name)?.size ?? 0);
			let state: BoardLog['state'] = 'queued';
			if (log.state === 'over-limit') {
				state = 'over-limit';
			} else if (copying) {
				state = 'copying';
			} else if (savedBytes >= log.size) {
				state = 'synced';
			}
			// A log the robot is still writing can grow past the size it had when sync checked
			return { name: log.name, date: log.date, size: Math.max(log.size, savedBytes), saved: savedBytes, state };
		});
	// Logs that are partly copied are in the folder, but aren't ready to open yet
	const unfinishedKey = boardLogs
		.filter((log) => log.state !== 'synced')
		.map((log) => log.name)
		.join('\n');
	const [localRuns, setLocalRuns] = useState<Run[]>();
	useEffect(() => {
		if (!STUDIO_NATIVE || !folder) {
			return undefined;
		}
		let current = true;
		const load = async () => {
			const found = await syncedRuns(folder, new Set(unfinishedKey.split('\n'))).catch(() => []);
			if (current) {
				setLocalRuns(found);
			}
		};
		void load();
		return () => {
			current = false;
		};
	}, [folder, unfinishedKey]);

	const loading =
		STUDIO_NATIVE && (enabled || started) && !localRuns && status.type !== 'error' && status.type !== 'other-app';
	return { enabled, demo, boardLogs, localRuns: localRuns ?? [], loading, folder, status };
}
