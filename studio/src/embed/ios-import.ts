import { createInputLayout } from '@doglog/dashboards/agent/layouts';
import { layoutSchema } from '@doglog/dashboards/agent/schemas';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';
import { createDashboard } from '@/dashboards/dashboards';
import { joinLayouts, maxPanesAlong, createPane, type PaneNode } from '@doglog/dashboards/panes/layout';
import { createPersistedAtom } from '@/lib/persisted-store';
import * as z from 'zod';
const imported = createPersistedAtom('imported-ios', z.array(z.string()), []);

// Previous native versions saved an ordered list without split directions or pane IDs.
export function importNativeDashboards(items: { id: string; title: string; panels: unknown[] }[]) {
	const seen = new Set(imported.get());
	for (const item of items) {
		if (seen.has(item.id)) {
			continue;
		}
		const children = item.panels.map((panel) =>
			createInputLayout(layoutSchema.parse(panel), { widgetType: getWidgetDefinition, entryOf: () => undefined }),
		);

		do {
			const rows: PaneNode[] = [];
			while (children.length > 0 && rows.length < maxPanesAlong) {
				rows.push(joinLayouts(children.splice(0, maxPanesAlong)));
			}
			const layout: PaneNode =
				rows.length > 1
					? { ...createPane(), kind: 'split', direction: 'column', children: rows }
					: (rows[0] ?? createPane());
			createDashboard('bottom', { name: item.title, layout });
		} while (children.length > 0);
		seen.add(item.id);
		imported.set([...seen]);
	}
}
