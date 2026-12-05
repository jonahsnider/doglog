import { defineConfig } from 'drizzle-kit';

export default defineConfig({
	dialect: 'sqlite',
	driver: 'durable-sqlite',
	schema: './dashboard-sync/schema.ts',
	out: './dashboard-sync/migrations',
});
