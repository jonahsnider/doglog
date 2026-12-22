import { defineEnv, string } from 'void/env';

export default defineEnv({
	TURN_KEY_ID: string().optional(),
	TURN_API_TOKEN: string().optional(),
	// Shared with Convex, which signs tickets and admin requests for dashboard sync with it, see `dashboard-sync/tokens.ts`
	DASHBOARD_SYNC_SECRET: string(),
});
