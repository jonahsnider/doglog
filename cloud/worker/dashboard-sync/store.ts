// A dashboard's updates, epoch, staged snapshot, and revoked memberships, in its Durable Object's SQLite database
import { and, count, eq, gt, lte, max, min, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import migrations from './migrations/migrations.js';
import { dashboard, revoked, staged, updates } from './schema';

/** Catching up is sent in pages, so a long backlog isn't read into memory at once */
const maxPageBytes = 4 * 1024 * 1024;

export type Staged = typeof staged.$inferSelect;

export class DashboardStore {
	private readonly storage: DurableObjectStorage;
	private readonly db;

	constructor(storage: DurableObjectStorage) {
		this.storage = storage;
		this.db = drizzle(storage);
	}

	migrate(): void {
		migrate(this.db, migrations);
	}

	/** Delete everything, ex. when the dashboard is deleted */
	async clear(): Promise<void> {
		await this.storage.deleteAll();
		this.migrate();
	}

	/** The epoch the updates are encoded for, `undefined` before anything is stored */
	epoch(): number | undefined {
		return this.db.select({ epoch: dashboard.epoch }).from(dashboard).get()?.epoch;
	}

	setEpoch(epoch: number): void {
		this.db
			.insert(dashboard)
			.values({ id: 0, epoch })
			.onConflictDoUpdate({ target: dashboard.id, set: { epoch } })
			.run();
	}

	staged(): Staged | undefined {
		return this.db.select().from(staged).get();
	}

	/** The first and last update's seqs, 0 without updates */
	bounds(): { first: number; last: number } {
		const row = this.db
			.select({ first: min(updates.seq), last: max(updates.seq) })
			.from(updates)
			.get();
		return { first: row?.first ?? 0, last: row?.last ?? 0 };
	}

	/**
	 * The updates after `after`, up to about a page of them. Returns at least one when there are any, so an update larger
	 * than a page is still sent.
	 */
	page(after: number): { seq: number; data: Uint8Array }[] {
		const sizes = this.db
			.select({ seq: updates.seq, size: sql<number>`length(${updates.data})` })
			.from(updates)
			.where(gt(updates.seq, after))
			.orderBy(updates.seq)
			.all();
		let through = after;
		let bytes = 0;
		for (const { seq, size } of sizes) {
			if (through > after && bytes + size > maxPageBytes) {
				break;
			}
			through = seq;
			bytes += size;
		}
		return this.db
			.select()
			.from(updates)
			.where(and(gt(updates.seq, after), lte(updates.seq, through)))
			.orderBy(updates.seq)
			.all();
	}

	/** Add an update after the last. A snapshot replaces the updates through `replacesThrough` in the same write. */
	append(data: Uint8Array, replacesThrough?: number): number {
		const seq = this.bounds().last + 1;
		this.db.transaction((tx) => {
			if (replacesThrough !== undefined) {
				tx.delete(updates).where(lte(updates.seq, replacesThrough)).run();
			}
			tx.insert(updates).values({ seq, data }).run();
		});
		return seq;
	}

	stage(snapshot: Omit<Staged, 'id'>): void {
		this.db
			.insert(staged)
			.values({ id: 0, ...snapshot })
			.onConflictDoUpdate({ target: staged.id, set: snapshot })
			.run();
	}

	dropStaged(): void {
		this.db.delete(staged).run();
	}

	/**
	 * Move to a later epoch, replacing the updates with the snapshot staged for it. Without one, the team secret was
	 * replaced when nobody had it, and nobody can read the updates anymore.
	 */
	advance(epoch: number): void {
		const snapshot = this.staged();
		this.db.transaction((tx) => {
			tx.delete(updates).run();
			if (snapshot?.epoch === epoch) {
				tx.insert(updates)
					.values({ seq: snapshot.baseSeq + 1, data: snapshot.data })
					.run();
			}
			tx.delete(staged).run();
			tx.update(dashboard).set({ epoch }).run();
		});
	}

	revoke(membershipId: string): void {
		this.db.insert(revoked).values({ membershipId }).onConflictDoNothing().run();
	}

	isRevoked(membershipId: string): boolean {
		const row = this.db.select({ count: count() }).from(revoked).where(eq(revoked.membershipId, membershipId)).get();
		return (row?.count ?? 0) > 0;
	}

	/** Add updates with their seqs, skipping ones already stored. Returns false if the dashboard is under another epoch. */
	import(epoch: number, imported: { seq: number; data: Uint8Array }[]): boolean {
		const current = this.epoch();
		if (current !== undefined && current !== epoch) {
			return false;
		}
		const { last } = this.bounds();
		this.db.transaction((tx) => {
			tx.insert(dashboard).values({ id: 0, epoch }).onConflictDoNothing().run();
			for (const update of imported) {
				if (update.seq > last) {
					tx.insert(updates).values(update).run();
				}
			}
		});
		return true;
	}
}
