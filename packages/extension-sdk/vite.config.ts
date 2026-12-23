import { esmExternalRequirePlugin } from 'rolldown/plugins';
import { defineConfig } from 'vite-plus';

export default defineConfig({
	lint: {
		options: {
			typeAware: true,
			typeCheck: true,
		},
		categories: {
			correctness: 'error',
			perf: 'error',
		},
	},
	pack: {
		entry: ['src/widget.ts', 'src/parser.ts'],
		format: ['esm'],
		// The React store shim uses require("react"), which browsers can't resolve.
		plugins: [esmExternalRequirePlugin({ external: ['react'] })],
		deps: { onlyBundle: ['@tanstack/react-store', 'use-sync-external-store'], alwaysBundle: ['react'] },
		dts: { generator: 'tsgo' },
	},
});
