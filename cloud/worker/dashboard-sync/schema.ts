// A dashboard's SQLite tables, in its Durable Object
import { customType, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const bytes = customType<{ data: Uint8Array; driverData: ArrayBuffer }>({
	dataType: () => 'blob',
	// Copied, since a decoded message's bytes are a view into the whole frame
	toDriver: (value) => value.slice().buffer,
	fromDriver: (value) => new Uint8Array(value),
});

/** The dashboard's updates in order. A snapshot replaces the updates it includes. */
export const updates = sqliteTable('updates', {
	seq: integer().primaryKey(),
	data: bytes().notNull(),
});

/** The team's epoch the updates are encoded for, a single row once anything is stored */
export const dashboard = sqliteTable('dashboard', {
	id: integer().primaryKey(),
	epoch: integer().notNull(),
});

/** A snapshot of every update through `baseSeq`, encoded for the team's next epoch, a single row while it's staged */
export const staged = sqliteTable('staged', {
	id: integer().primaryKey(),
	epoch: integer().notNull(),
	baseSeq: integer('base_seq').notNull(),
	/** In milliseconds since the epoch */
	stagedAt: integer('staged_at').notNull(),
	data: bytes().notNull(),
});

/** Memberships that ended, whose tickets are refused */
export const revoked = sqliteTable('revoked', {
	membershipId: text('membership_id').primaryKey(),
});
