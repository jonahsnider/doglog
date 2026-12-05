import { decodeImportBlobMeta, type LoroDoc, type PeerID, VersionVector } from 'loro-crdt';
import { base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
import * as z from 'zod';
import { docs, idsStore } from '@/dashboards/dashboards';
import { deleteDashboardDoc, saveDashboardDoc } from '@/dashboards/doc';
import { createPersistedAtom } from '@/lib/persisted-store';

const stateSchema = z
	.record(
		z.string(),
		z.object({
			/** The last Cloud update imported into the local document */
			pulledSeq: z.number(),
			/** Encoded version vector of everything Cloud already has, unset until this device first uploads */
			pushed: z.string().optional(),
			/** The membership local edits were made under, they're only uploaded while it lasts */
			membershipId: z.string(),
			/** The team's epoch when this device last synced it, see `teams.setEncryption` in Cloud */
			epoch: z.number().optional(),
		}),
	)
	.catch({});

export type SyncState = z.infer<typeof stateSchema>[string];

/** How far each Cloud dashboard has synced on this device, by dashboard ID */
const syncStateStore = createPersistedAtom('cloud-sync', stateSchema, {});

export function getSyncState(id: string): SyncState | undefined {
	return syncStateStore.get()[id];
}

export function setSyncState(id: string, state: SyncState | undefined): void {
	syncStateStore.set((states) => {
		const others = Object.fromEntries(Object.entries(states).filter(([other]) => other !== id));
		return state ? { ...others, [id]: state } : others;
	});
}

/** Drop a local copy whose edits can't be uploaded, it's downloaded again from Cloud */
export function discard(id: string): void {
	idsStore.set((ids) => ids.filter((other) => other !== id));
	docs.delete(id);
	deleteDashboardDoc(id);
	setSyncState(id, undefined);
}

export function encodeVersion(version: VersionVector): string {
	return uint8ArrayToBase64(version.encode());
}

export function decodeVersion(encoded: string): VersionVector {
	return VersionVector.decode(base64ToUint8Array(encoded));
}

/** Whether a document has changes Cloud doesn't have yet */
export function hasUnpushed(version: VersionVector, pushed: string | undefined): boolean {
	return pushed === undefined || (version.compare(decodeVersion(pushed)) ?? 1) > 0;
}

function mergeVersion(pushed: string, other: Map<PeerID, number>): string {
	const merged = decodeVersion(pushed).toJSON();
	for (const [peer, counter] of other) {
		merged.set(peer, Math.max(merged.get(peer) ?? 0, counter));
	}
	return encodeVersion(VersionVector.parseJSON(merged));
}

/** Add an imported update's changes to what Cloud has, so they aren't uploaded back */
function includeUpdate(pushed: string, update: Uint8Array): string {
	return mergeVersion(pushed, decodeImportBlobMeta(update, false).partialEndVersionVector.toJSON());
}

/** Add an uploaded version to what Cloud has, keeping updates imported while it uploaded */
export function includeVersion(pushed: string | undefined, version: VersionVector): string {
	return pushed === undefined ? encodeVersion(version) : mergeVersion(pushed, version.toJSON());
}

/**
 * Save a Cloud dashboard after importing `updates`, through `seq`. A saved document leaves out updates waiting for one
 * it's missing, so the cursor only moves once none are, and they're downloaded again until then, ex. from a snapshot
 * that replaced the one they wait for.
 */
export function savePulled(
	id: string,
	doc: LoroDoc,
	seq: number,
	updates: Uint8Array[],
	epoch: number,
	membershipId: string,
) {
	saveDashboardDoc(id, doc);
	const state = getSyncState(id);
	setSyncState(id, {
		pulledSeq: doc.exportPendingUpdates() === undefined ? seq : (state?.pulledSeq ?? 0),
		epoch,
		membershipId: state?.membershipId ?? membershipId,
		pushed:
			state?.pushed === undefined
				? undefined
				: updates.reduce((pushed, update) => includeUpdate(pushed, update), state.pushed),
	});
}
