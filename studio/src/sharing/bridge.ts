import { getDoc, getSharing, idsStore } from '@/dashboards/dashboards';
import { getTreeDoc, saveTree } from '@/dashboards/folders';
import { bridgeScope, guestScope, localId } from '@/dashboards/scope';
import { saveDashboardDoc } from '@/dashboards/saved-doc';
import { readSharing } from '@doglog/dashboards/dashboards/doc';
import type { LoroDoc } from 'loro-crdt';

/** Exchange only missing operations. Independent bridges see the same operation IDs. */
function merge(from: LoroDoc, to: LoroDoc, save: () => void) {
	const version = to.oplogVersion();
	const comparison = version.compare(from.oplogVersion());
	if (comparison === 1 || comparison === 0) {
		return;
	}
	to.import(from.export({ mode: 'update', from: version }));
	save();
}

/** Only existing team documents can be edited through the robot. Guest IDs never become new Cloud dashboards. */
export function syncBridge() {
	const cloud = bridgeScope();
	const guest = guestScope();
	if (cloud === undefined || guest === undefined) {
		return;
	}
	const tree = getTreeDoc(cloud);
	const copy = getTreeDoc(guest);
	merge(copy, tree, () => saveTree(cloud));
	merge(tree, copy, () => saveTree(guest));
	const ids = new Set(idsStore.get());
	const added: string[] = [];
	for (const id of ids) {
		if (getSharing(id).scope !== cloud) {
			continue;
		}
		const doc = getDoc(id).doc;
		const key = localId(guest, id);
		if (!ids.has(key)) {
			saveDashboardDoc(key, doc);
			added.push(key);
			continue;
		}
		const peer = getDoc(key).doc;
		if (readSharing(peer).scope !== cloud) {
			continue;
		}
		merge(peer, doc, () => saveDashboardDoc(id, doc));
		merge(doc, peer, () => saveDashboardDoc(key, peer));
	}
	if (added.length > 0) {
		idsStore.set((current) => [...current, ...added]);
	}
}
