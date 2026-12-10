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
	// Studio's build constants, for the Studio modules agent commands use, see `agent/`
	define: {
		STUDIO_VERSION: JSON.stringify('cloud'),
		STUDIO_DESKTOP_COMMIT: 'null',
		STUDIO_DESKTOP: 'false',
		STUDIO_EMBED: 'false',
	},
	resolve: {
		// Studio's code imports its own modules with `@/`
		tsconfigPaths: true,
		// Studio's StyleX styles are compiled by its own build, see `stylex-shim.ts`
		alias: { '@stylexjs/stylex': new URL('./stylex-shim.ts', import.meta.url).pathname },
	},
});
