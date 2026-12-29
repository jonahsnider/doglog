import authApple from '@convex-dev/auth/components/apple/convex.config.js';
import authGoogle from '@convex-dev/auth/components/google/convex.config.js';
import auth from '@convex-dev/auth/convex.config.js';
import passkey from '@convex-dev/auth/components/passkey/convex.config.js';
import mcp from '@convex-dev/mcp/convex.config.js';
import posthog from '@posthog/convex/events-only/convex.config.js';
import { defineApp } from 'convex/server';
import { v } from 'convex/values';

const app = defineApp({
	env: {
		STUDIO_ORIGIN: v.string(),
		AUTH_SSO_PROVIDERS: v.optional(v.string()),
		// Sign in with Apple: the deployment's Services ID, the developer team, and its own key's ID and `.p8` contents
		AUTH_APPLE_CLIENT_ID: v.string(),
		AUTH_APPLE_TEAM_ID: v.string(),
		AUTH_APPLE_KEY_ID: v.string(),
		AUTH_APPLE_PRIVATE_KEY: v.string(),
		AUTH_GOOGLE_CLIENT_ID: v.string(),
		AUTH_GOOGLE_CLIENT_SECRET: v.string(),
		// The Worker that stores dashboards, ex. `https://cloud.doglog.dev`, and the secret it shares with Convex, see
		// `cloudDashboards.ts`
		DASHBOARD_SYNC_URL: v.string(),
		DASHBOARD_SYNC_SECRET: v.string(),
		// Product analytics, see `analytics.ts`. Only production sets the token, so other deployments send nothing.
		POSTHOG_PROJECT_TOKEN: v.optional(v.string()),
		POSTHOG_HOST: v.optional(v.string()),
	},
});

app.use(auth);
app.use(posthog, {
	env: { POSTHOG_PROJECT_TOKEN: app.env.POSTHOG_PROJECT_TOKEN, POSTHOG_HOST: app.env.POSTHOG_HOST },
});
// The hosted MCP server's OAuth and connections, see `agents.ts`
app.use(mcp);
app.use(passkey);
app.use(authApple, {
	httpPrefix: '/oauth/apple',
	env: {
		CLIENT_ID: app.env.AUTH_APPLE_CLIENT_ID,
		TEAM_ID: app.env.AUTH_APPLE_TEAM_ID,
		KEY_ID: app.env.AUTH_APPLE_KEY_ID,
		PRIVATE_KEY: app.env.AUTH_APPLE_PRIVATE_KEY,
	},
});
app.use(authGoogle, {
	httpPrefix: '/oauth/google',
	env: {
		CLIENT_ID: app.env.AUTH_GOOGLE_CLIENT_ID,
		CLIENT_SECRET: app.env.AUTH_GOOGLE_CLIENT_SECRET,
	},
});

export default app;
