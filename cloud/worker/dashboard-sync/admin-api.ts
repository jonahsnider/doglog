// Convex's calls to the dashboard sync Worker, at `/dashboard-sync/admin/<name>` with an admin token. The Worker
// validates each request body with these schemas, see `routes/dashboard-sync/admin`, and Convex validates each response,
// see `callDashboardSync` in `convex/cloudDashboards.ts`. Each call is safe to retry.
import { base64ToUint8Array } from 'uint8array-extras';
import { z } from 'zod';

const dashboards = { teamId: z.string(), dashboardIds: z.array(z.string()) };
const done = z.object({ ok: z.literal(true) });

export const adminApi = {
	backfill: {
		body: z.object({ teamId: z.string(), dashboardId: z.string(), epoch: z.int(), apply: z.boolean() }),
		response: z.object({ complete: z.boolean() }),
	},
	/** A member left or was removed: refuse their tickets and close their connections */
	revoke: {
		body: z.object({ ...dashboards, membershipId: z.string() }),
		response: done,
	},
	/** Delete dashboards stored under an epoch before `before`, so a copy uploaded since then stays */
	delete: {
		body: z.object({ ...dashboards, before: z.int() }),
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
			// Absent until Convex switches to team storage.
			migrate: z.array(z.string()).optional(),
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
	/** Copy a dashboard's updates from Convex with their seqs, skipping ones already copied */
	import: {
		body: z.object({
			teamId: z.string(),
			dashboardId: z.string(),
			epoch: z.int(),
			updates: z.array(z.object({ seq: z.int().positive(), data: z.base64().transform(base64ToUint8Array) })),
		}),
		/** `imported` is false when the dashboard is stored under another epoch, so it can't have them */
		response: z.object({ imported: z.boolean() }),
	},
};

export type AdminPath = keyof typeof adminApi;
