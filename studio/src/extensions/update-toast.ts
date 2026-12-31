import { nanoid } from 'nanoid';
import { toastManager } from '@/components/toast';
import { getExtensions, watchExtensions } from './manager';
import type { ExtensionManifest } from './manifest';

/** The last usable version of each team and managed package */
const versions = new Map<string, string>();
let group: { toastId: string; updated: Set<string> } | undefined;

/** Updates share a toast while it's open, since packages download one at a time */
function announce({ id, name, version }: ExtensionManifest) {
	if (!group || !toastManager.isOpen(group.toastId)) {
		group = { toastId: nanoid(), updated: new Set() };
	}
	const { toastId, updated } = group;
	updated.add(id);
	toastManager.update(toastId, {
		type: 'success',
		title: updated.size === 1 ? `${name} updated to v${version}` : `${updated.size} extensions updated`,
	});
}

function checkVersions() {
	const extensions = getExtensions();
	for (const key of versions.keys()) {
		if (!extensions.some((item) => item.key === key)) {
			versions.delete(key);
		}
	}
	for (const { key, source, active, error, manifest } of extensions) {
		// A failed download keeps the last usable version, so its retry still counts as an update
		if ((source !== 'team' && source !== 'managed') || error !== undefined) {
			continue;
		}
		const previous = versions.get(key);
		versions.set(key, manifest.version);
		if (active && previous !== undefined && previous !== manifest.version) {
			announce(manifest);
		}
	}
}

/** Show a toast when a team or managed extension updates on its own */
export function startUpdateToasts() {
	checkVersions();
	return watchExtensions(checkVersions);
}
