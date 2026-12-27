import { dashboardName, mainWidgetType } from '@doglog/dashboards/dashboards/label';
import { bindsEntries } from '@doglog/dashboards/widgets/widget-definition';
import { getComputedEntries } from '@/dashboards/computed';
import { getDashboardNotes } from '@doglog/dashboards/dashboards/doc';
import { allWidgetTypes } from '@/widgets/registry';
import { entryLimit, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { paneRects } from '@/panes/pane-highlights';
import { folderContents } from '@/dashboards/folders';
import { canSplitPane, panes } from '@doglog/dashboards/panes/layout';
import { canAccessScope } from './ios-sharing';
import { getDashboard, getDoc, getSidebarRows } from '@/dashboards/dashboards';
export const widgetChoices = allWidgetTypes.map((type) => {
	const limit = entryLimit(type.id);
	return {
		id: type.id,
		name: type.name,
		entries: bindsEntries(type),
		options: Boolean(type.options?.length),
		limit: Number.isFinite(limit) ? limit : null,
	};
});

export function dashboardRows(team?: string) {
	const { local, shared } = getSidebarRows();
	const rows = [...shared.filter((row) => canAccessScope(row.scope, team)), ...local];
	// The sidebar is in tree order. Flat move menus need the path to distinguish folders with the same name.
	const paths = new Map<string, string>();
	const used = new Set<string>();
	return rows.map((row) => {
		const common = {
			id: row.id,
			parent: row.parentId,
			depth: row.depth,
			scope: row.scope,
		};
		if (row.kind === 'folder') {
			const parent = row.parentId === undefined ? undefined : paths.get(row.parentId);
			const path = parent === undefined ? row.folder.name : `${parent} / ${row.folder.name}`;
			let destination = path;
			for (let i = 2; used.has(destination); i++) {
				destination = `${path} (${i})`;
			}
			paths.set(row.id, destination);
			used.add(destination);
			const ids = folderContents(row.scope, row.id).dashboards.filter((id) => getDashboard(id));
			return Object.assign(common, {
				hasDashboards: ids.length > 0,
				locked: ids.some((id) => getDashboard(id)?.locked === true),
				title: row.folder.name,
				destination,
				color: row.folder.color,
				folder: true,
			});
		}
		const dashboard = getDashboard(row.id)!;
		const loaded = getDoc(row.id);
		return Object.assign(common, {
			folder: false,
			mainWidget: mainWidgetType(dashboard.layout)?.id,
			title: dashboardName(dashboard),
			name: dashboard.name,
			locked: dashboard.locked === true,
			undo: loaded.canTravel('undo'),
			redo: loaded.canTravel('redo'),
			focus: dashboard.focusedPaneId,
			layout: dashboard.layout.kind === 'split' ? JSON.stringify(dashboard.layout) : undefined,
			rects: paneRects(dashboard.layout),
			notes: getDashboardNotes(loaded.doc).toString(),
			computed: [...getComputedEntries(row.id)].map(([name, value]) => ({
				name,
				formula: value.formula,
				unit: value.unit,
			})),
			panes: panes(dashboard.layout).map(({ id, widget }) => ({
				id,
				type: widget?.type,
				widget: JSON.stringify(widget),
				entries: widgetBindings(widget).map((binding) => binding.name),
				right: canSplitPane(dashboard.layout, id, 'row'),
				down: canSplitPane(dashboard.layout, id, 'column'),
			})),
		});
	});
}

// Native lists can show local titles before the renderer starts. Shared rows require fresh access checks.
export function dashboardPreview(rows: ReturnType<typeof dashboardRows>) {
	return JSON.stringify(
		rows.filter((row) => row.scope === undefined),
		['id', 'title', 'folder', 'parent', 'depth', 'color', 'mainWidget', 'locked'],
	);
}
