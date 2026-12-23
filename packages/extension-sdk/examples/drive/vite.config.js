import { defineConfig } from 'vite';

export default defineConfig({
	base: './',
	server: { cors: true, port: 5174, strictPort: true },
	build: { rolldownOptions: { input: ['value.html', 'graph.html', 'swerve.html', 'orientation.html'] } },
});
