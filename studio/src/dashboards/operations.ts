import {
	checkPaneMove,
	createBindingsEdit,
	createPaneEdit,
	deleteBindingEdit,
	requirePane,
	updateBindingEdit,
	updatePaneEdit,
} from '@doglog/dashboards/agent/layout-edits';
import { closeDashboardPane, moveDashboardPane, splitDirectionFor, getZoomedPane } from '@/dashboards/panes';
import { flushData } from '@/data/data-store';
import { layoutContext } from '@/dashboards/layout-context';
import { focusPane, zoomPane } from '@/dashboards/pane-state';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import { describeLayout } from '@doglog/dashboards/agent/describe-layout';
import { createInputLayout } from '@doglog/dashboards/agent/layouts';
import { showNewDashboard } from '@/commands/commands';
import { createDashboard, type Dashboard, getDashboard, updateDashboard } from '@/dashboards/dashboards';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import { getSource } from '@/data/source';
import { createPane } from '@doglog/dashboards/panes/layout';
import { isMobileLayout } from '@/lib/mobile-layout';
import { getRouter } from '@/lib/app-router';

export function requireDashboard(id: string): Dashboard {
	const dashboard = getDashboard(id);
	if (!dashboard) {
		throw new AgentError(`There's no dashboard \`${id}\`, see \`dashboard_list\`.`);
	}
	return dashboard;
}

export function describeDashboard(id: string) {
	const dashboard = requireDashboard(id);
	flushData();
	const sourceOpen = getSource() !== undefined;
	return {
		id,
		name: dashboardName(dashboard),
		shared: dashboard.shared,
		locked: dashboard.locked === true,
		problems: sourceOpen ? undefined : ["No source is open, so bindings can't be checked against its entries."],
		layout: describeLayout(dashboard.layout, layoutContext, sourceOpen, isMobileLayout()),
	};
}

export async function createAndShowDashboard({
	name,
	layout,
}: {
	name?: string;
	layout?: Parameters<typeof createInputLayout>[0];
}) {
	flushData();
	const trimmed = name?.trim();
	const { id } = createDashboard('top', {
		name: trimmed === '' ? undefined : trimmed,
		layout: layout ? createInputLayout(layout, layoutContext) : createPane(),
	});
	await showNewDashboard(getRouter(), id);
	return describeDashboard(id);
}

export function addPane(input: Parameters<typeof createPaneEdit>[1]) {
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
}

export function changePane(input: Parameters<typeof updatePaneEdit>[1]) {
	requireDashboard(input.dashboardId);
	flushData();
	updateDashboard(input.dashboardId, (dashboard) => ({
		...dashboard,
		layout: updatePaneEdit(dashboard.layout, input, layoutContext),
	}));
	return describeDashboard(input.dashboardId);
}

export function movePane(input: Parameters<typeof checkPaneMove>[1]) {
	checkPaneMove(requireDashboard(input.dashboardId).layout, input);
	moveDashboardPane(input.dashboardId, input.paneId, input.targetPaneId, input.side);
	return describeDashboard(input.dashboardId);
}

export function revealPane(dashboardId: string, paneId: string): void {
	const dashboard = requireDashboard(dashboardId);
	requirePane(dashboard.layout, paneId);
	const zoomed = getZoomedPane(dashboard);
	if (zoomed && zoomed.id !== paneId) {
		zoomPane(dashboardId, undefined);
	}
	focusPane(dashboardId, paneId);
}

export function closePane({ dashboardId, paneId }: { dashboardId: string; paneId: string }) {
	requirePane(requireDashboard(dashboardId).layout, paneId);
	closeDashboardPane(dashboardId, paneId);
	return describeDashboard(dashboardId);
}

export function addBindings(input: Parameters<typeof createBindingsEdit>[1]) {
	requireDashboard(input.dashboardId);
	flushData();
	let bindingIds: string[] = [];
	updateDashboard(input.dashboardId, (dashboard) => {
		const created = createBindingsEdit(dashboard.layout, input, layoutContext);
		bindingIds = created.bindingIds;
		return { ...dashboard, layout: created.layout };
	});
	return { bindingIds, dashboard: describeDashboard(input.dashboardId) };
}

export function changeBinding(input: Parameters<typeof updateBindingEdit>[1]) {
	requireDashboard(input.dashboardId);
	flushData();
	updateDashboard(input.dashboardId, (dashboard) => ({
		...dashboard,
		layout: updateBindingEdit(dashboard.layout, input, layoutContext),
	}));
	return describeDashboard(input.dashboardId);
}

export function removeBinding(input: Parameters<typeof deleteBindingEdit>[1]) {
	requireDashboard(input.dashboardId);
	updateDashboard(input.dashboardId, (dashboard) => ({
		...dashboard,
		layout: deleteBindingEdit(dashboard.layout, input),
	}));
	return describeDashboard(input.dashboardId);
}
