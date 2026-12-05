// Convex's calls to dashboards, see `dashboard-sync/admin-api.ts`, need a short-lived token signed with the secret
// Convex and the Worker share
import { bearerAuth } from 'hono/bearer-auth';
import { defineMiddleware } from 'void';
import { env } from 'void/env';
import { verifyToken } from '../dashboard-sync/tokens';

const adminAuth = bearerAuth({
	verifyToken: async (token) => (await verifyToken(env.DASHBOARD_SYNC_SECRET, 'admin', token)) !== undefined,
});

export default defineMiddleware((c, next) =>
	c.req.path.startsWith('/dashboard-sync/admin/') ? adminAuth(c, next) : next(),
);
