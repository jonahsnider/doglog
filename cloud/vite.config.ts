import { defineConfig } from 'vite-plus';

const generated = ['convex/_generated/'];

export default defineConfig({
	lint: {
		ignorePatterns: [...generated, 'worker/'],
	},
});
