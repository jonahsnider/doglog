// Calls to the dashboard sync Worker, which stores the team's Cloud dashboards, see `cloudDashboards.ts`. Kept apart so
// the hosted MCP server can call it without importing team functions, see `mcp.ts`.
import {
	pipeline,
	withBaseUrl,
	withHeaders,
	withHttpError,
	withJsonBody,
	withJsonResponse,
	withTimeout,
} from 'fetch-extras';
import type { z } from 'zod';
import { type AdminPath, adminApi } from '../worker/dashboard-sync/admin-api';
import { signToken } from '../worker/dashboard-sync/tokens';
import { env } from './_generated/server';

/** The Worker that stores dashboards, and the secret that signs what Convex vouches for */
export function syncConfig() {
	return { url: env.DASHBOARD_SYNC_URL, secret: env.DASHBOARD_SYNC_SECRET };
}

/**
 * Call the dashboard sync Worker, see `cloud/worker/dashboard-sync/admin-api.ts`. Throws when it can't be reached or
 * responds with an error.
 */
export async function callDashboardSync<P extends AdminPath>(
	path: P,
	body: z.input<(typeof adminApi)[P]['body']>,
): Promise<z.output<(typeof adminApi)[P]['response']>> {
	const { url, secret } = syncConfig();
	const { token } = await signToken(secret, 'admin', {});
	const call = pipeline(
		fetch,
		withTimeout(30_000),
		withBaseUrl(`${url}/dashboard-sync/admin/`),
		withHeaders({ Authorization: `Bearer ${token}` }),
		withJsonBody(),
		withHttpError(),
		withJsonResponse({ schema: adminApi[path].response }),
	);
	return call(path, { method: 'POST', body }) as Promise<z.output<(typeof adminApi)[P]['response']>>;
}
