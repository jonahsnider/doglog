import { defineHandler } from 'void';
import { env } from 'void/env';
import { verifyToken } from '../../dashboard-sync/tokens';
import DashboardSync from '../../durable-objects/dashboard-sync';

export const GET = defineHandler(async (c) => {
	const ticket = await verifyToken(env.DASHBOARD_SYNC_SECRET, 'team', c.req.query('ticket') ?? '');
	if (!ticket) return c.text('Invalid ticket', 401);
	if (c.req.header('Upgrade') !== 'websocket') return c.text('Expected a WebSocket', 426);
	return DashboardSync.get(ticket.teamId).fetch(c.req.raw);
});
