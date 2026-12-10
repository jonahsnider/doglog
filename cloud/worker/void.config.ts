import { defineConfig } from 'void/config';

// A separate Worker for a Convex dev deployment, on workers.dev, see `cloud/scripts/deploy-dev-worker.ts`. Void has no
// named environments, so that script swaps in the dev Worker's own lock file.
const dev = process.env['DOGLOG_DEV_WORKER'] === '1';

export default defineConfig({
	worker: {
		compatibility_date: '2026-11-15',
	},
	cloudflare: {
		...(dev
			? { name: 'doglog-cloud-dev', workers_dev: true }
			: { name: 'doglog-cloud', routes: [{ pattern: 'cloud.doglog.dev', custom_domain: true }], workers_dev: false }),
		// Set explicitly, since changing a secret drops what Void recorded from the last deploy
		preview_urls: false,
		upload_source_maps: true,
		// Request telemetry must not log dashboard links.
		observability: {
			enabled: false,
			issues: { enabled: false },
			logs: { enabled: false },
			traces: { enabled: false },
		},
	},
});
