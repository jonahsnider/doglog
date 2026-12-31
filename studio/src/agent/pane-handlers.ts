// Agent commands for panes and bindings, through the same functions the user's edits use, so they're undoable, saved,
// and shared
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { describeDashboard, requireDashboard } from '@/agent/dashboard-handlers';
import {
	checkPaneMove,
	createBindingsEdit,
	createPaneEdit,
	deleteBindingEdit,
	requirePane,
	updateBindingEdit,
	updatePaneEdit,
} from '@doglog/dashboards/agent/layout-edits';
import { updateDashboard } from '@/dashboards/dashboards';
import { closeDashboardPane, moveDashboardPane, splitDirectionFor } from '@/dashboards/panes';
import { flushData } from '@/data/data-store';
import { layoutContext } from '@/agent/layout-context';

export const paneHandlers: Pick<
	Handlers,
	'pane_create' | 'pane_update' | 'pane_move' | 'pane_delete' | 'binding_create' | 'binding_update' | 'binding_delete'
> = {
	pane_create: (input) => {
		requireDashboard(input.dashboardId);
		flushData();
		let paneId = '';
		updateDashboard(input.dashboardId, (dashboard) => {
			const created = createPaneEdit(
				dashboard.layout,
				input,
				layoutContext,
				input.direction ?? splitDirectionFor(input.paneId),
			);
			paneId = created.paneId;
			return { ...dashboard, layout: created.layout, focusedPaneId: created.paneId };
		});
		return { paneId, dashboard: describeDashboard(input.dashboardId) };
	},

	pane_update: (input) => {
		requireDashboard(input.dashboardId);
		flushData();
		updateDashboard(input.dashboardId, (dashboard) => ({
			...dashboard,
			layout: updatePaneEdit(dashboard.layout, input, layoutContext),
		}));
		return describeDashboard(input.dashboardId);
	},

	pane_move: (input) => {
		checkPaneMove(requireDashboard(input.dashboardId).layout, input);
		moveDashboardPane(input.dashboardId, input.paneId, input.targetPaneId, input.side);
		return describeDashboard(input.dashboardId);
	},

	pane_delete: ({ dashboardId, paneId }) => {
		requirePane(requireDashboard(dashboardId).layout, paneId);
		closeDashboardPane(dashboardId, paneId);
		return describeDashboard(dashboardId);
	},

	binding_create: (input) => {
		requireDashboard(input.dashboardId);
		flushData();
		let bindingIds: string[] = [];
		updateDashboard(input.dashboardId, (dashboard) => {
			const created = createBindingsEdit(dashboard.layout, input, layoutContext);
			bindingIds = created.bindingIds;
			return { ...dashboard, layout: created.layout };
		});
		return { bindingIds, dashboard: describeDashboard(input.dashboardId) };
	},

	binding_update: (input) => {
		requireDashboard(input.dashboardId);
		flushData();
		updateDashboard(input.dashboardId, (dashboard) => ({
			...dashboard,
			layout: updateBindingEdit(dashboard.layout, input, layoutContext),
		}));
		return describeDashboard(input.dashboardId);
	},

	binding_delete: (input) => {
		requireDashboard(input.dashboardId);
		updateDashboard(input.dashboardId, (dashboard) => ({
			...dashboard,
			layout: deleteBindingEdit(dashboard.layout, input),
		}));
		return describeDashboard(input.dashboardId);
	},
};
