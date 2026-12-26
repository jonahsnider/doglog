import { hashKey } from '@tanstack/react-query';
import { getDashboard, getDoc, docs, idsStore, subscribeDashboards } from '@/dashboards/dashboards';
import { type PaneNode, panes } from '@doglog/dashboards/panes/layout';
import { type ComputedDefinition, writeComputed } from '@doglog/dashboards/dashboards/computed-doc';
import { checkComputed } from '@/computed/check';
import { getVisibleEntries, type Entry } from '@/data/data-store';
import { widgetOptionsPane } from '@/panes/widget-options-handle';

export function viewerControls(show: (input: { id: string }) => unknown, updateOptions: (options: unknown) => void) {
	let stopWatching: (() => void) | undefined;
	return {
		toggleWidgetOptions() {
			const layout = getDashboard('viewer')?.layout;
			if (layout?.kind === 'pane') {
				widgetOptionsPane.set((current) => (current === layout.id ? undefined : layout.id));
			}
		},
		check(input: ComputedDefinition & { name: string }) {
			const sources = getVisibleEntries();
			for (const map of sources.length > 0 ? sources.map((source) => source.map) : [new Map<string, Entry>()]) {
				const problem = checkComputed(map, input).errors[0];
				if (problem) {
					throw new Error(problem.message);
				}
			}
		},
		async show(
			layout: PaneNode,
			locked: boolean,
			computed: (ComputedDefinition & { name: string })[],
			options: unknown,
			saveWidget: (key: string, before: string, after: string) => void,
		) {
			stopWatching?.();
			const open = widgetOptionsPane.get();
			if (open !== undefined) {
				const previous = getDashboard('viewer')?.layout;
				const type = (tree: PaneNode) => panes(tree).find((pane) => pane.id === open)?.widget?.type;
				// Native saves echo the edited widget back through show. Keep its options open for further edits.
				if (
					!previous ||
					previous.kind !== layout.kind ||
					type(layout) === undefined ||
					type(previous) !== type(layout)
				) {
					widgetOptionsPane.set(undefined);
				}
			}
			updateOptions(options);
			const id = 'viewer';
			docs.delete(id);
			const { doc } = getDoc(id, { layout, locked });
			for (const { name, ...definition } of computed) {
				writeComputed(doc, name, definition);
			}
			doc.commit();
			idsStore.set([id]);
			await show({ id });
			const previous = new Map(panes(layout).map((pane) => [pane.id, pane.widget]));
			stopWatching = subscribeDashboards(() => {
				const current = getDashboard(id);
				if (!current) {
					return;
				}
				for (const { id: key, widget: after } of panes(current.layout)) {
					const before = previous.get(key);
					if (before && after && before !== after && hashKey([after]) !== hashKey([before])) {
						previous.set(key, after);
						saveWidget(key, JSON.stringify(before), JSON.stringify(after));
					}
				}
			});
		},
	};
}
