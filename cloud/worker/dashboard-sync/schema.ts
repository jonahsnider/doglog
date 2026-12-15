// Each team stores independent streams. The original single-dashboard objects use the empty key.
import { customType, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core';

const bytes = customType<{ data: Uint8Array; driverData: ArrayBuffer }>({
	dataType: () => 'blob',
	// Copied, since a decoded message's bytes are a view into the whole frame
	toDriver: (value) => value.slice().buffer,
	fromDriver: (value) => new Uint8Array(value),
});

/** The dashboard's updates in order. A snapshot replaces the updates it includes. */
export const updates = sqliteTable(
	'updates',
	{
		dashboardId: text('dashboard_id').notNull().default(''),
		seq: integer().notNull(),
		data: bytes().notNull(),
	},
	(t) => [primaryKey({ columns: [t.dashboardId, t.seq] })],
);

/** The epoch of each dashboard's updates. In team objects the empty key stores the minimum accepted epoch. */
export const dashboard = sqliteTable('dashboard', {
	id: integer().primaryKey(),
	dashboardId: text('dashboard_id').notNull().default('').unique(),
	epoch: integer().notNull(),
});

/** A snapshot of every update through `baseSeq`, encoded for the team's next epoch, a single row while it's staged */
export const staged = sqliteTable('staged', {
	id: integer().primaryKey(),
	dashboardId: text('dashboard_id').notNull().default('').unique(),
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

// Old objects stop accepting writes before the team copies their first page.
export const frozen = sqliteTable('frozen', { id: integer().primaryKey() });
