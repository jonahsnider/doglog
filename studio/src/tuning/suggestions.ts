import { panes, type PaneNode } from '@doglog/dashboards/panes/layout';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';
import { use } from 'react';
import { WidgetBindingsContext } from '@/entries/drag';
import { DashboardIdContext, updateLayout } from '@/dashboards/panes';
import { useBindingSources } from '@/widgets/source-entries';
import {
	addEntries,
	type BindingSource,
	resolveWidgetBindings,
	widgetBindings,
} from '@doglog/dashboards/widgets/bindings';
import type { Entry } from '@/data/data-store';
import { findTunables } from './tunables';

// Shared logging roots give no evidence about the mechanism.
const namespaces = new Set([
	'robot',
	'doglog',
	'advantagekit',
	'smartdashboard',
	'nt',
	'subsystems',
	'realoutputs',
	'replayoutputs',
	'tuning',
	'tunables',
	'tunable',
]);

// Match whole path components and words like Elevator in elevatorHeight, never Arm in Warmup.
function terms(name: string) {
	const parts = name.split('/').filter(Boolean);
	const words = parts.at(-1)?.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/gu) ?? [];
	return new Set([...parts, ...words].map((part) => part.toLowerCase()));
}

export function suggestTunables(
	layout: PaneNode,
	entries: readonly Entry[],
	listed: ReadonlyMap<string, unknown>,
	sources: readonly BindingSource<Entry>[],
) {
	const visible = new Set<string>();
	for (const { widget } of panes(layout)) {
		if (!widget || widget.type === 'tuning') {
			continue;
		}
		const type = getWidgetDefinition(widget.type);
		if (!type) {
			continue;
		}
		const resolved = resolveWidgetBindings(type, widget, widgetBindings(widget), () => undefined, sources);
		for (const { hidden, entry } of resolved) {
			if (!hidden && entry) {
				visible.add(entry.name);
			}
		}
	}
	const scores = new Map<string, number>();
	for (const name of visible) {
		for (const term of terms(name)) {
			if (namespaces.has(term)) {
				continue;
			}
			scores.set(term, (scores.get(term) ?? 0) + 1);
		}
	}
	if (scores.size === 0) {
		return [];
	}

	const groups = new Map<string, { label: string; names: string[]; score: number }>();
	for (const { entry, table, mutable } of findTunables(entries)) {
		if (!mutable || !table || listed.has(entry.name)) {
			continue;
		}
		const label = table.split('/').findLast((part) => scores.has(part.toLowerCase()));
		if (label === undefined) {
			continue;
		}
		const group = groups.get(label) ?? { label, names: [], score: scores.get(label.toLowerCase())! };
		group.names.push(entry.name);
		groups.set(label, group);
	}
	return [...groups.values()].toSorted((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, 3);
}

export function useSuggestions(
	layout: PaneNode,
	entries: readonly Entry[],
	listed: ReadonlyMap<string, unknown>,
	connected: boolean,
) {
	const sources = useBindingSources();
	const widget = use(WidgetBindingsContext);
	const dashboardId = use(DashboardIdContext);
	if (!widget || widget.locked || !connected) {
		return [];
	}
	return suggestTunables(layout, entries, listed, sources).map(({ label, names }) => ({
		id: label,
		label: `Add ${label} (${names.length})`,
		onClick: () => updateLayout(dashboardId, (current) => addEntries(current, widget.paneId, names)),
	}));
}
