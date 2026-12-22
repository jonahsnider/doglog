import { defineConfig } from 'void/config';

// A separate Worker for a Convex dev deployment, on workers.dev, see `cloud/scripts/deploy-dev-worker.ts`. Void has no
// named environments, so that script swaps in the dev Worker's own lock file.
const dev = process.env['DOGLOG_DEV_WORKER'] === '1';

export default defineConfig({
	worker: {
		compatibility_date: '2026-11-15',
	},
	cloudflare: {
		ratelimits: [{ name: 'TURN_LIMIT', namespace_id: dev ? '1002' : '1001', simple: { limit: 30, period: 60 } }],
		...(dev
			? { name: 'doglog-cloud-dev', workers_dev: true, routes: [] }
			: { name: 'doglog-cloud', routes: [{ pattern: 'cloud.doglog.dev', custom_domain: true }], workers_dev: false }),
		// Set explicitly, since changing a secret drops what Void recorded from the last deploy
		preview_urls: false,
		upload_source_maps: true,
		// Only Issues, which records failures without logs or traces, and drops the query strings sync tickets and log
		// links carry. `enabled` would turn on logs, which keep every request's URL. Deploys overwrite what's set in the
		// dashboard, so this has to match it.
		observability: {
			enabled: false,
			issues: { enabled: true },
			logs: { enabled: false },
			traces: { enabled: false },
		},
	},
});
