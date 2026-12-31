import { useSyncExternalStore } from 'react';
import type { LoroDoc } from 'loro-crdt';
import { getDashboard, getDoc, subscribeDashboards } from './dashboards';
import { canEditDashboards } from '@/embed/options';

type Variables = {
	local: Map<string, string>;
	version?: string;
	encoded: Map<string, string>;
	values: ReadonlyMap<string, unknown>;
};
const states = new WeakMap<LoroDoc, Variables>();
const listeners = new Set<() => void>();

function state(doc: LoroDoc) {
	let current = states.get(doc);
	if (!current) {
		current = { local: new Map(), encoded: new Map(), values: new Map() };
		states.set(doc, current);
	}
	return current;
}

export function getDashboardVariables(id: string): ReadonlyMap<string, unknown> {
	const { doc } = getDoc(id);
	const current = state(doc);
	const version = JSON.stringify(doc.frontiers());
	if (current.version !== version) {
		const encoded = new Map<string, string>();
		for (const [name, json] of [...doc.getMap('variables').entries(), ...current.local]) {
			if (typeof json === 'string') {
				encoded.set(name, json);
			}
		}
		if (
			encoded.size !== current.encoded.size ||
			[...encoded].some(([name, json]) => current.encoded.get(name) !== json)
		) {
			const values = new Map<string, unknown>();
			for (const [name, json] of encoded) {
				try {
					values.set(
						name,
						current.encoded.get(name) === json && current.values.has(name)
							? current.values.get(name)
							: JSON.parse(json),
					);
				} catch {
					continue;
				}
			}
			current.encoded = encoded;
			current.values = values;
		}
		current.version = version;
	}
	return current.values;
}

export function setDashboardVariable(id: string, name: string, json: string | undefined, persist: boolean) {
	const dashboard = getDashboard(id);
	if (!dashboard || !name || (persist && (dashboard.locked === true || !canEditDashboards()))) {
		return;
	}
	if (json !== undefined) {
		try {
			JSON.parse(json);
		} catch {
			return;
		}
	}
	const { doc } = getDoc(id);
	const current = state(doc);
	if (persist || json === undefined) {
		current.local.delete(name);
	} else {
		current.local.set(name, json);
	}
	delete current.version;
	if (persist) {
		const saved = doc.getMap('variables');
		if (json === undefined) {
			saved.delete(name);
		} else if (saved.get(name) !== json) {
			saved.set(name, json);
		}
		doc.commit();
	}
	for (const notify of listeners) {
		notify();
	}
}

export function subscribeVariables(listener: () => void) {
	listeners.add(listener);
	const stop = subscribeDashboards(listener);
	return () => {
		listeners.delete(listener);
		stop();
	};
}

export function useDashboardVariables(id: string) {
	return useSyncExternalStore(subscribeVariables, () => getDashboardVariables(id));
}
