import { dashboardName, mainWidgetType, suggestDashboardName } from '@doglog/dashboards/dashboards/label';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { bindsEntries, widgetTitle } from '@doglog/dashboards/widgets/widget-definition';
import type { Widget } from '@doglog/dashboards/panes/layout';
import { getComputedEntries } from '@/dashboards/computed';
import { getDashboardNotes } from '@doglog/dashboards/dashboards/doc';
import { allWidgetTypes } from '@/widgets/registry';
import { entryLimit, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { paneRects } from '@/panes/pane-highlights';
import { folderContents } from '@/dashboards/folders';
import { canSplitPane, isBalanced, panes } from '@doglog/dashboards/panes/layout';
import { isCloudScope } from '@/cloud/session';
import { canAccessScope, savedDashboardTeam } from './ios-sharing';
import { getDashboard, getDoc, getSidebarRows } from '@/dashboards/dashboards';
import { getZoomedPane } from '@/dashboards/panes';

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

/** A widget's name in its pane's header, ex. "Controller 1" */
function paneTitle(widget: Widget | undefined) {
	const type = allWidgetTypes.find(({ id }) => id === widget?.type);
	return type ? widgetTitle(type, optionValues(type, widget, [])) : widget?.type;
}

export function dashboardRows() {
	const team = savedDashboardTeam();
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
			suggestedName: suggestDashboardName(dashboard.layout),
			locked: dashboard.locked === true,
			undo: loaded.canTravel('undo'),
			redo: loaded.canTravel('redo'),
			focus: dashboard.focusedPaneId,
			zoomed: getZoomedPane(dashboard)?.id,
			layout: dashboard.layout.kind === 'split' ? JSON.stringify(dashboard.layout) : undefined,
			balanced: isBalanced(dashboard.layout),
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
				title: paneTitle(widget),
				widget: JSON.stringify(widget),
				entries: widgetBindings(widget).map((binding) => binding.name),
				right: canSplitPane(dashboard.layout, id, 'row'),
				down: canSplitPane(dashboard.layout, id, 'column'),
			})),
		});
	});
}

// Keep the last signed-in list while the renderer starts. Robot and guest rows need a live robot.
export function dashboardPreview(rows: ReturnType<typeof dashboardRows>) {
	const visible = rows.filter((row) => row.scope === undefined || isCloudScope(row.scope));
	return JSON.stringify(
		visible.map((row) => {
			const { id, scope, title, folder, parent, depth, locked } = row;
			const common = { id, scope, title, folder, parent, depth, locked };
			if (!('panes' in row)) {
				return Object.assign(common, { color: row.color });
			}
			return Object.assign(common, {
				mainWidget: row.mainWidget,
				focus: row.focus,
				zoomed: row.zoomed,
				rects: row.rects,
				panes: row.panes.map(({ id: paneId, type, right, down }) => {
					const choice = widgetChoices.find((item) => item.id === type);
					return {
						id: paneId,
						type,
						label: choice?.name,
						options: choice?.options,
						entries: [],
						right,
						down,
					};
				}),
			});
		}),
	);
}
