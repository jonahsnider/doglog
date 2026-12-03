// Keeps the team's runs on this device in sync with Cloud: follows Cloud's, sends changes made on this device, saves
// changes found by listing the storage, and writes the team's API key to the storage when Cloud needs a new one. See
// the log-storage spec's Cloud keeps the runs and the cloud-api spec's team API key.
import { useSelector } from '@tanstack/react-store';
import { useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useEffect } from 'react';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import { toastManager } from '@/components/toast';
import { createStorage } from '@/storage/client';
import { pendingChangesStore, queueChanges, setCloudRuns, useCloudRuns } from '@/storage/cloud-runs';
import { apiKeyPath } from '@/storage/format';
import { canReach, useListing } from '@/storage/listing';
import { reconcile } from '@/storage/reconcile';
import { useTeamStorage } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';

/** Matches `maxChanges` in `cloud/convex/runs.ts` */
const batchSize = 500;

async function sha256(text: string): Promise<string> {
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
	return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function CloudRunsSync({ teamId }: { teamId: string }) {
	const listed = useQuery(api.runs.list);
	const apply = useMutation(api.runs.apply);
	const pending = useSelector(pendingChangesStore);
	const storage = useTeamStorage();
	const listing = useListing();
	const cloud = useCloudRuns();
	const apiKeyNeeded = useQuery(api.apiKeys.needed);
	const propose = useMutation(api.apiKeys.propose);
	const confirm = useMutation(api.apiKeys.confirm);

	useEffect(() => {
		if (listed) {
			setCloudRuns({ teamId, ...listed });
		}
	}, [listed, teamId]);

	// One window sends the changes, oldest first. Changes for another team are dropped.
	const waiting = pending.length > 0;
	useEffect(() => {
		if (!waiting) {
			return undefined;
		}
		const controller = new AbortController();
		const send = async () => {
			for (;;) {
				const queued = pendingChangesStore.get();
				const batch = queued.slice(0, batchSize);
				if (batch.length === 0 || controller.signal.aborted) {
					return;
				}
				const changes = batch.filter((item) => item.teamId === teamId).map((item) => item.change);
				try {
					if (changes.length > 0) {
						// react-doctor-disable-next-line react-doctor/async-await-in-loop -- In order, so later changes see earlier ones
						await apply({ changes }); // oxlint-disable-line no-await-in-loop
					}
				} catch (error) {
					if (!(error instanceof ConvexError)) {
						throw error;
					}
					// Cloud refuses them every time, so they're dropped instead of holding up the rest
					toastManager.add({ type: 'error', title: 'Couldn’t save changes to runs', description: String(error.data) });
				}
				pendingChangesStore.set((current) => current.slice(batch.length));
			}
		};
		navigator.locks.request('doglog-storage-changes', { signal: controller.signal }, send).catch(() => {
			// Aborted, or Cloud couldn't be reached, which is tried again when the changes change
		});
		return () => controller.abort();
	}, [apply, teamId, waiting]);

	// Save changes made to the storage outside Studio, once this device's own changes are in Cloud
	const files = listing.data?.error === undefined ? listing.data : undefined;
	useEffect(() => {
		if (!files || !cloud || waiting || listed === undefined) {
			return;
		}
		queueChanges(reconcile(files.files, cloud, files.at));
	}, [cloud, files, listed, waiting]);

	// Write a new API key to the storage when Cloud needs one, see the cloud-api spec's replace the API key
	const connection = storage && canReach(storage.connection) ? storage.connection : undefined;
	useEffect(() => {
		if (apiKeyNeeded !== true || !connection) {
			return;
		}
		const write = async () => {
			const key = `dl_${uint8ArrayToBase64(crypto.getRandomValues(new Uint8Array(32)), { urlSafe: true })}`;
			const id = await propose({ hash: await sha256(key) });
			await createStorage(connection).write(apiKeyPath, new TextEncoder().encode(`${key}\n`), 'text/plain');
			await confirm({ id });
		};
		// Another device may be writing it, or the storage can't be reached, tried again when either changes
		write().catch(() => {});
	}, [apiKeyNeeded, confirm, connection, propose]);

	return null;
}
