import { defineConfig } from 'vite-plus';

export default defineConfig({
	test: { include: ['convex/**/*.test.ts', 'scripts/**/*.test.ts'] },
});
