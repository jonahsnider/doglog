import * as z from 'zod';
import { commands } from '@doglog/dashboards/agent/commands';
import { requirePane } from '@doglog/dashboards/agent/layout-edits';
import { getRouter, dashboardHandlers, describeDashboard, requireDashboard } from '@/agent/dashboard-handlers';
import { paneHandlers } from '@/agent/pane-handlers';
import { currentDashboard } from '@/commands/dashboard-commands';
import { focusPane, zoomPane } from '@/dashboards/pane-state';
import { getFocusedPane, getZoomedPane } from '@/dashboards/panes';
import { isExportingVideo } from '@/desktop/video-export';
import { canEditDashboards } from '@/embed/options';
import type { Dashboard, DashboardReply, DashboardRequest } from '../../../packages/extension-sdk/src/dashboard';

const requestSchema = z.discriminatedUnion('action', [
	z.strictObject({ action: z.literal('get') }),
	commands.dashboard_create.input.extend({ action: z.literal('create') }),
	commands.pane_create.input.omit({ dashboardId: true }).extend({ action: z.literal('add') }),
	commands.pane_update.input.omit({ dashboardId: true }).extend({ action: z.literal('update') }),
	commands.pane_move.input.omit({ dashboardId: true }).extend({ action: z.literal('move') }),
	commands.pane_delete.input.omit({ dashboardId: true }).extend({ action: z.enum(['focus', 'close']) }),
	commands.binding_create.input.omit({ dashboardId: true }).extend({ action: z.literal('bind') }),
	commands.binding_delete.input.omit({ dashboardId: true }).extend({ action: z.literal('unbind') }),
]) satisfies z.ZodType<DashboardRequest>;

async function execute(input: z.infer<typeof requestSchema>, dashboardId: string | undefined) {
	if (input.action === 'create') {
		return dashboardHandlers.dashboard_create(input);
	}
	if (dashboardId === undefined) {
		throw new Error('Open a dashboard first.');
	}
	switch (input.action) {
		case 'get':
			return describeDashboard(dashboardId);
		case 'focus': {
			const dashboard = requireDashboard(dashboardId);
			requirePane(dashboard.layout, input.paneId);
			const zoomed = getZoomedPane(dashboard);
			if (zoomed && zoomed.id !== input.paneId) {
				zoomPane(dashboardId, undefined);
			}
			focusPane(dashboardId, input.paneId);
			return describeDashboard(dashboardId);
		}
		case 'add':
			return (await paneHandlers.pane_create({ ...input, dashboardId })).dashboard;
		case 'update':
			return paneHandlers.pane_update({ ...input, dashboardId });
		case 'move':
			return paneHandlers.pane_move({ ...input, dashboardId });
		case 'close':
			return paneHandlers.pane_delete({ ...input, dashboardId });
		case 'bind':
			return (await paneHandlers.binding_create({ ...input, dashboardId })).dashboard;
		case 'unbind':
			return paneHandlers.binding_delete({ ...input, dashboardId });
		default:
			throw new Error('Unknown dashboard action.');
	}
}

/** Only the window chooses the dashboard. A prerendered widget cannot act on the visible dashboard. */
export async function requestDashboard(
	request: unknown,
	shownId: string | undefined,
	ownerId?: string,
): Promise<Dashboard> {
	if (ownerId !== undefined && ownerId !== shownId) {
		throw new Error('This dashboard is no longer visible.');
	}
	const input = requestSchema.parse(request);
	if (input.action !== 'get' && (!canEditDashboards() || isExportingVideo())) {
		throw new Error('Dashboard changes are unavailable.');
	}
	const dashboard = commands.dashboard_get.output!.parse(await execute(input, shownId));
	return { ...dashboard, focusedPaneId: getFocusedPane(requireDashboard(dashboard.id)).id };
}

export async function replyDashboard(request: unknown, reply: unknown, ownerId?: string) {
	if (!(reply instanceof MessagePort)) {
		return;
	}
	let result: DashboardReply;
	try {
		result = { dashboard: await requestDashboard(request, currentDashboard(getRouter())?.id, ownerId) };
	} catch (error) {
		result = { error: error instanceof Error ? error.message : String(error) };
	}
	reply.postMessage(result, []);
	reply.close();
}
