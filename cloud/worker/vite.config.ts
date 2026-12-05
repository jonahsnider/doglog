import { voidPlugin } from 'void';
import { defineConfig, lazyPlugins, type Plugin } from 'vite-plus';

const generated = ['.void/', '.void-wrangler.jsonc', '.cloudflare/', 'dist/', 'dashboard-sync/migrations/'];

/** Drizzle's migrations import their SQL files as text, see `dashboard-sync/migrations` */
const sqlText: Plugin = {
	name: 'sql-text',
	transform: (code, id) => (id.endsWith('.sql') ? `export default ${JSON.stringify(code)};` : undefined),
};

export default defineConfig({
	lint: {
		ignorePatterns: generated,
	},
	// Lazy since `voidPlugin()` reads and writes project files as soon as it's called, which linting doesn't need
	plugins: [sqlText, lazyPlugins(() => [voidPlugin()])],
	resolve: {
		// Studio's code imports its own modules with `@/`
		tsconfigPaths: true,
	},
});
