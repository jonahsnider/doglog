import { type Entry, subscribeVisibleEntries } from './data-store';
import { AliasEntry } from './alias-entry';
import { ProcessorEntry } from './processor-entry';
import { FieldEntry } from './field-entry';
import { schedulerType } from '@doglog/dashboards/widgets/graph/roles';
import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { type Dashboard, getDashboards, subscribeDashboards } from '@/dashboards/dashboards';
import { driverStationPrefixes, withoutNtPrefix } from '@doglog/dashboards/data/entry-names';
import { alternateEntryNames, findEntry, isStudioEntry, systemcorePrefix } from '@/data/samples';
import type { ReadonlyNtClient } from '@/nt/client';
import { panes } from '@doglog/dashboards/panes/layout';
import { settingsStore } from '@/settings';
import { tunablesPrefixes } from '@doglog/dashboards/widgets/tuning';
import { widgetBindings } from '@doglog/dashboards/widgets/bindings';

// The timeline, controller widgets, and Tuning widget read these without an explicit binding.
export const builtInPrefixes = [
	'/FMSInfo/',
	...driverStationPrefixes,
	'/DS:',
	`${systemcorePrefix}/Netcomm/Control/`,
	...tunablesPrefixes,
];

/** Names of the entries dashboards bind, as live sessions name them, see `findEntry()` */
function boundEntryNames(entries: ReadonlyMap<string, Entry>): Set<string> {
	const names = new Set<string>();
	const dependencies = new Set<Entry>();
	for (const name of dashboardEntryNames(getDashboards())) {
		const entry = findEntry(entries, name);
		if (entry instanceof AliasEntry || entry instanceof ProcessorEntry) {
			dependencies.add(entry);
		} else {
			names.add(name);
		}
	}
	// Visit shared inputs once, without reading samples or starting processors.
	for (const entry of dependencies) {
		if (entry instanceof AliasEntry) {
			dependencies.add(entry.original);
		} else if (entry instanceof ProcessorEntry) {
			for (const input of entry.inputs) {
				dependencies.add(input);
			}
		} else {
			names.add(withoutNtPrefix(entry instanceof FieldEntry ? entry.root.name : entry.name));
		}
	}
	return names;
}

export function dashboardEntryNames(dashboards: Dashboard[]): string[] {
	return dashboards
		.flatMap(({ layout }) => panes(layout))
		.flatMap(({ widget }) => widgetBindings(widget))
		.map((binding) => withoutNtPrefix(binding.name))
		.filter((name) => name.startsWith('/') && !isStudioEntry(name));
}

/**
 * Keep the faster NT4 subscriptions in sync with dashboard bindings and topics discovered on this connection. Topics are
 * named as the live session names them, with `prefix` before the server's names, ex. `/Systemcore` for Systemcore's.
 */
export function prioritizeLiveTopics(
	nt: ReadonlyNtClient,
	entries: ReadonlyMap<string, Entry>,
	prefix = '',
	remote = false,
) {
	/** Only this server's names, as it names them */
	const toServer = (names: Iterable<string>) =>
		[...names].filter((name) => name.startsWith(`${prefix}/`)).map((name) => name.slice(prefix.length));
	const announced = new Map<string, string>();
	const groups = new Map<string, 'Alerts' | 'Mechanism2d' | 'String Chooser'>();
	let queued = false;
	let closed = false;

	const refresh = () => {
		if (queued) {
			return;
		}
		queued = true;
		queueMicrotask(() => {
			queued = false;
			if (closed) {
				return;
			}
			if (!remote && !settingsStore.get().reduceLiveBandwidth) {
				nt.setLivePriority('full');
				return;
			}
			const topics = new Set<string>();
			const prefixes = new Set(builtInPrefixes);
			for (const name of announced.keys()) {
				if (name.endsWith('/.type')) {
					topics.add(name);
				}
			}
			for (const [name, type] of groups) {
				if (type === 'String Chooser') {
					prefixes.add(`${name}/`);
				}
				if (type === 'Alerts') {
					topics.add(`${name}/errors`);
					topics.add(`${name}/warnings`);
				}
			}
			function addTopic(name: string): boolean {
				if (groups.get(name) === 'Mechanism2d' && !announced.has(name)) {
					prefixes.add(`${name}/`);
					return true;
				}
				// Generated struct fields and array elements get their samples from a real NT topic.
				let root = name;
				while (!announced.has(root) && root.lastIndexOf('/') > 0) {
					root = root.slice(0, root.lastIndexOf('/'));
				}
				const kind = getEntryKind(announced.get(root) ?? '');
				if (!announced.has(name) && kind !== 'struct' && !kind.endsWith('[]')) {
					return false;
				}
				topics.add(root);
				if (announced.get(root) === schedulerType) {
					topics.add(`${root}/Events`);
				}
				return true;
			}
			for (const name of boundEntryNames(entries)) {
				if (!addTopic(name) && !alternateEntryNames(name).some((alternate) => addTopic(alternate))) {
					topics.add(name);
				}
			}
			nt.setLivePriority({ topics: toServer(topics), prefixes: toServer(prefixes) });
		});
	};
	const unsubscribe = subscribeDashboards(refresh);
	const unsubscribeEntries = subscribeVisibleEntries(refresh);
	refresh();

	return {
		announce(name: string, type: string) {
			if (announced.get(name) !== type) {
				announced.set(name, type);
				refresh();
			}
		},
		unannounce(name: string) {
			if (announced.delete(name)) {
				if (name.endsWith('/.type')) {
					groups.delete(name.slice(0, -'/.type'.length));
				}
				refresh();
			}
		},
		value(name: string, value: unknown) {
			if (!name.endsWith('/.type')) {
				return;
			}
			const group = name.slice(0, -'/.type'.length);
			if (value === 'Alerts' || value === 'Mechanism2d' || value === 'String Chooser') {
				if (groups.get(group) !== value) {
					groups.set(group, value);
					refresh();
				}
			} else if (groups.delete(group)) {
				refresh();
			}
		},
		close() {
			closed = true;
			unsubscribe();
			unsubscribeEntries();
		},
	};
}
