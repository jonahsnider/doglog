import { hashKey } from '@tanstack/react-query';
import { getDashboard, getDoc, docs, idsStore, subscribeDashboards } from '@/dashboards/dashboards';
import { type Widget, createPane } from '@doglog/dashboards/panes/layout';
import { type ComputedDefinition, writeComputed } from '@doglog/dashboards/dashboards/computed-doc';
import { checkComputed } from '@/computed/check';
import { getVisibleEntries, type Entry } from '@/data/data-store';
export function viewerControls(show: (input: { id: string }) => unknown, updateOptions: (options: unknown) => void) {
	let stopWatching: (() => void) | undefined;
	return {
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
			key: string,
			widget: Widget,
			locked: boolean,
			computed: (ComputedDefinition & { name: string })[],
			options: unknown,
			saveWidget: (before: string, after: string) => void,
		) {
			stopWatching?.();
			updateOptions(options);
			const id = 'viewer';
			docs.delete(id);
			const { doc } = getDoc(id, { layout: { ...createPane(), id: key, widget }, locked });
			for (const { name, ...definition } of computed) {
				writeComputed(doc, name, definition);
			}
			doc.commit();
			idsStore.set([id]);
			await show({ id });
			let before = widget;
			stopWatching = subscribeDashboards(() => {
				const layout = getDashboard(id)?.layout;
				if (layout?.kind !== 'pane' || !layout.widget || layout.id !== key) {
					return;
				}
				const after = layout.widget;
				if (hashKey([after]) !== hashKey([before])) {
					saveWidget(JSON.stringify(before), JSON.stringify(after));
					before = after;
				}
			});
		},
	};
}
