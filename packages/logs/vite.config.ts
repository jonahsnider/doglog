import { defineConfig } from 'vite-plus';

export default defineConfig({
	lint: {
		rules: {
			'eslint/no-restricted-imports': [
				'error',
				{ patterns: ['**/studio/**', '**/cloud/**', 'react', 'react/*', '@/*'] },
			],
		},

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
		name: 'logs',
		root: import.meta.dirname,
	},
});
