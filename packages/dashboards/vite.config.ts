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
	test: {
		name: 'dashboards',
		root: import.meta.dirname,
	},
});
