// A device's connection to one team dashboard, with a ticket from `cloudDashboards.connect` in Convex
import { defineHandler } from 'void';
import { env } from 'void/env';
import { verifyToken } from '../../dashboard-sync/tokens';
import DashboardSync, { dashboardObjectName } from '../../durable-objects/dashboard-sync';

export const GET = defineHandler(async (c) => {
	const ticket = await verifyToken(env.DASHBOARD_SYNC_SECRET, 'ticket', c.req.query('ticket') ?? '');
	if (!ticket || ticket.dashboardId !== c.req.param('dashboardId')) {
		return c.text('Invalid ticket', 401);
	}
	if (c.req.header('Upgrade') !== 'websocket') {
		return c.text('Expected a WebSocket', 426);
	}
	return DashboardSync.get(dashboardObjectName(ticket.teamId, ticket.dashboardId)).fetch(c.req.raw);
});
