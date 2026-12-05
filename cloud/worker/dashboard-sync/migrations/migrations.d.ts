// Types for Drizzle's generated `migrations.js`, which `pnpm db:generate` rewrites
declare const migrations: Parameters<typeof import('drizzle-orm/durable-sqlite/migrator').migrate>[1];
export default migrations;
