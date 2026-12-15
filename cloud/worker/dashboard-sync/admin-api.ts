// Convex's calls to the dashboard sync Worker, at `/dashboard-sync/admin/<name>` with an admin token. The Worker
// validates each request body with these schemas, see `routes/dashboard-sync/admin`, and Convex validates each response,
// see `callDashboardSync` in `convex/dashboardSync.ts`. Each call is safe to retry.
import { z } from 'zod';

const done = z.object({ ok: z.literal(true) });

export const adminApi = {
	/** A member left or was removed: refuse their tickets and close their connections */
	revoke: {
		body: z.object({ teamId: z.string(), membershipId: z.string() }),
		response: done,
	},
	/** Delete dashboards stored under an epoch before `before`, so a copy uploaded since then stays */
	delete: {
		body: z.object({ teamId: z.string(), before: z.int() }),
		response: done,
	},
	/**
	 * Run a hosted MCP server's command on the team's Cloud dashboards, see `agent/dashboards.ts`. `issued` is when
	 * Convex checked the agent's connection under `epoch`, and `dashboardIds` are the team's dashboards.
	 */
	agent: {
		body: z.object({
			teamId: z.string(),
			epoch: z.int(),
			issued: z.number(),
			dashboardIds: z.array(z.string()),
			command: z.string(),
			input: z.unknown(),
			newDashboardId: z.string().regex(/^[0-9A-Za-z]{16}$/u),
		}),
		/** `created` are dashboards to add to the team in Convex, `error` is for the agent */
		response: z.union([
			z.object({ result: z.unknown(), created: z.array(z.string()) }),
			z.object({ error: z.string() }),
		]),
	},
};

export type AdminPath = keyof typeof adminApi;
