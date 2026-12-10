// The team's storage connection on this device, kept so storage works without reaching Cloud, see the log-storage spec.
// Kept free of Convex imports like `@/cloud/session`.
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { clear, createStore } from 'idb-keyval';
import * as z from 'zod';
import { storageConnection } from '@doglog/dashboards/agent/cloud-commands';
import { createPersistedAtom } from '@/lib/persisted-store';

const teamStorageSchema = z
	.object({
		teamId: z.string(),
		connection: storageConnection,
	})
	.nullable()
	.catch(null);

export type TeamStorage = NonNullable<z.infer<typeof teamStorageSchema>>;

/** The team's storage connection, `null` without one. Shared by every window. */
export const teamStorageStore = createPersistedAtom('team-storage', teamStorageSchema, null);

export function useTeamStorage(): TeamStorage | null {
	return useSelector(teamStorageStore);
}

/** Which storage dialog the Cloud page shows, ex. replacing credentials after turning on end-to-end encryption */
export const storageDialogStore = createAtom<'set-up' | 'replace' | undefined>(undefined);

/** What Studio read from the storage and Cloud's runs, see `storage/listing.ts` and `storage/cloud-runs.ts` */
export const listingCache = createStore('doglog-storage', 'listing');

/**
 * Forget the team's storage and runs on this device, ex. after signing out or leaving the team. Logs in the sync folder
 * stay. The runs in memory and changes waiting for Cloud are forgotten by `cloud-runs.ts`, which follows this store.
 */
export function clearTeamStorage(): void {
	if (teamStorageStore.get() !== null) {
		teamStorageStore.set(null);
	}
	void clear(listingCache);
}
