import { defineEnv, string } from 'void/env';

export default defineEnv({
	// Shared with Convex, which signs tickets and admin requests for dashboard sync with it, see `dashboard-sync/tokens.ts`
	DASHBOARD_SYNC_SECRET: string(),
});
