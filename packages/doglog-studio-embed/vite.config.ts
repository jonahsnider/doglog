import { defineConfig } from 'vite-plus';

export default defineConfig({
	fmt: {
		singleQuote: true,
		useTabs: true,
		printWidth: 120,
		ignorePatterns: ['CHANGELOG.md'],
	},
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
		entry: ['src/index.ts', 'src/react.tsx'],
		format: ['esm'],
		deps: { neverBundle: ['react'] },
		dts: { generator: 'tsgo' },
	},
});
