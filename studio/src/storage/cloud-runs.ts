// The team's runs from Cloud on this device, and the changes to them waiting to be sent, see the log-storage spec's
// Cloud keeps the runs and changes without Cloud. Kept free of Convex imports, `cloud-runs-sync.tsx` talks to Cloud.
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { get, set } from 'idb-keyval';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import { listingCache, teamStorageStore } from '@/storage/team-storage';
import type { Change, ListedFile, ListedRun } from '../../../cloud/convex/runs';

export type { Change, ListedFile, ListedRun };

export interface CloudRuns {
	teamId: string;
	runs: ListedRun[];
	files: ListedFile[];
}

/** The team's runs as Cloud last sent them, kept so the Logs page works without reaching Cloud */
export const cloudRunsStore = createAtom<CloudRuns | undefined>(undefined);
const cacheKey = 'cloud-runs';
async function loadCached(): Promise<void> {
	const cached = await get<CloudRuns>(cacheKey, listingCache);
	if (cached && cloudRunsStore.get() === undefined) {
		cloudRunsStore.set(cached);
	}
}
void loadCached();

export function setCloudRuns(runs: CloudRuns | undefined): void {
	cloudRunsStore.set(runs);
	void set(cacheKey, runs, listingCache);
}

/** Changes to the team's runs that Cloud hasn't confirmed, kept after Studio restarts. Shared by every window. */
export const pendingChangesStore = createPersistedAtom(
	'storage-changes',
	z.array(z.object({ teamId: z.string(), change: z.custom<Change>((value) => typeof value === 'object') })).catch([]),
	[],
);

// Signing out or leaving the team forgets them, see `clearTeamStorage()`
teamStorageStore.subscribe((storage) => {
	if (storage === null) {
		cloudRunsStore.set(undefined);
		pendingChangesStore.set([]);
	}
});

/** Change the team's runs, in Cloud once it's reached */
export function queueChanges(changes: readonly Change[]): void {
	const teamId = teamStorageStore.get()?.teamId;
	if (teamId !== undefined && changes.length > 0) {
		pendingChangesStore.set((pending) => [...pending, ...changes.map((change) => ({ teamId, change }))]);
	}
}

const matches = (file: ListedFile, ref: { id: string } | { path: string }) =>
	'id' in ref ? file.id === ref.id : file.path === ref.path;

/** Show changes to videos and removals right away, before Cloud confirms them */
function withPending(runs: CloudRuns, pending: readonly Change[]): CloudRuns {
	let { files } = runs;
	let list = runs.runs;
	for (const change of pending) {
		if (change.type === 'update') {
			const { camera, offset, youtube } = change;
			const update = Object.fromEntries(
				Object.entries({ camera, offset, youtube }).filter(([, value]) => value !== undefined),
			);
			files = files.map((file) => (matches(file, change.file) ? { ...file, ...update } : file));
		} else if (change.type === 'remove') {
			files = files.filter((file) => !matches(file, change.file));
		} else if (change.type === 'removeRun') {
			files = files.filter((file) => file.runId !== change.run);
			list = list.filter((run) => run.id !== change.run);
		}
	}
	return { ...runs, runs: list, files };
}

/** The team's runs from Cloud with changes this device made, `undefined` until Cloud first sends them */
export function useCloudRuns(): CloudRuns | undefined {
	const teamId = useSelector(teamStorageStore, (storage) => storage?.teamId);
	const runs = useSelector(cloudRunsStore);
	const pending = useSelector(pendingChangesStore);
	if (!runs || runs.teamId !== teamId) {
		return undefined;
	}
	return withPending(
		runs,
		pending.filter((item) => item.teamId === teamId).map((item) => item.change),
	);
}
