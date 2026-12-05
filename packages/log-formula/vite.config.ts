import { defineConfig } from 'vite-plus';

export default defineConfig({
	lint: {
		ignorePatterns: ['src/parser.ts'],
		options: {
			typeAware: true,
			typeCheck: true,
		},
		categories: {
			correctness: 'error',
			perf: 'error',
		},
	},
	test: {
		name: 'log-formula',
		root: import.meta.dirname,
		benchmark: { include: ['tests/**/*.bench.ts'] },
	},
	pack: {
		entry: ['src/index.ts'],
		format: ['esm'],
		dts: { generator: 'tsgo' },
	},
});
