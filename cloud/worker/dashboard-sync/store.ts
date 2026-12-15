// Dashboard data is scoped by ID. Revoked memberships apply to the entire object.
import { and, count, eq, gt, lt, lte, max, min, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import migrations from './migrations/migrations.js';
import { dashboard, frozen, revoked, staged, updates } from './schema';

/** Catching up is sent in pages, so a long backlog isn't read into memory at once */
export const maxPageBytes = 4 * 1024 * 1024;

export type Staged = typeof staged.$inferSelect;

export class DashboardStore {
	private readonly storage: DurableObjectStorage;
	private readonly db;
	readonly dashboardId: string;

	constructor(storage: DurableObjectStorage, dashboardId = '', db = drizzle(storage)) {
		this.dashboardId = dashboardId;
		this.storage = storage;
		this.db = db;
	}

	migrate(): void {
		migrate(this.db, migrations);
	}

	forDashboard(id: string) {
		return new DashboardStore(this.storage, id, this.db);
	}

	freeze() {
		this.db.insert(frozen).values({ id: 0 }).onConflictDoNothing().run();
	}

	isFrozen() {
		return this.db.select().from(frozen).get() !== undefined;
	}

	/** While a copy is incomplete it has no epoch, so a retry resumes after its last durable page. */
	copyPage(page: { updates: { seq: number; data: Uint8Array }[]; last: number; epoch: number; snapshot?: Staged }) {
		if (this.epoch() !== undefined) return;
		this.db.transaction((tx) => {
			for (const { seq, data } of page.updates) {
				tx.insert(updates).values({ dashboardId: this.dashboardId, seq, data }).onConflictDoNothing().run();
				const stored = tx
					.select({ seq: updates.seq })
					.from(updates)
					.where(and(eq(updates.dashboardId, this.dashboardId), eq(updates.seq, seq), eq(updates.data, data)))
					.get();
				if (!stored) throw new Error('Dashboard copy verification failed.');
			}
			if ((page.updates.at(-1)?.seq ?? 0) >= page.last) {
				if (page.snapshot) {
					const { epoch, baseSeq, stagedAt, data } = page.snapshot;
					tx.insert(staged).values({ dashboardId: this.dashboardId, epoch, baseSeq, stagedAt, data }).run();
				}
				tx.insert(dashboard).values({ dashboardId: this.dashboardId, epoch: page.epoch }).run();
			}
		});
	}

	// A delayed reset must preserve dashboards already uploaded under the new epoch.
	deleteBefore(before: number) {
		this.db.transaction((tx) => {
			const old = tx.select({ id: dashboard.dashboardId }).from(dashboard).where(lt(dashboard.epoch, before)).all();
			for (const { id } of old) {
				tx.delete(updates).where(eq(updates.dashboardId, id)).run();
				tx.delete(staged).where(eq(staged.dashboardId, id)).run();
			}
			tx.delete(dashboard).where(lt(dashboard.epoch, before)).run();
			// A partially copied dashboard has no epoch yet.
			tx.delete(updates)
				.where(sql`${updates.dashboardId} NOT IN (SELECT dashboard_id FROM dashboard)`)
				.run();
			tx.insert(dashboard).values({ dashboardId: '', epoch: before }).onConflictDoNothing().run();
		});
	}

	/** Delete everything, ex. when the dashboard is deleted */
	async clear(): Promise<void> {
		await this.storage.deleteAll();
		this.migrate();
	}

	/** The epoch the updates are encoded for, `undefined` before anything is stored */
	epoch(): number | undefined {
		return this.db
			.select({ epoch: dashboard.epoch })
			.from(dashboard)
			.where(eq(dashboard.dashboardId, this.dashboardId))
			.get()?.epoch;
	}

	setEpoch(epoch: number): void {
		this.db
			.insert(dashboard)
			.values({ dashboardId: this.dashboardId, epoch })
			.onConflictDoUpdate({ target: dashboard.dashboardId, set: { epoch } })
			.run();
	}

	stagedAt() {
		return this.db.select({ time: staged.stagedAt }).from(staged).where(eq(staged.dashboardId, this.dashboardId)).get()
			?.time;
	}

	staged(): Staged | undefined {
		return this.db.select().from(staged).where(eq(staged.dashboardId, this.dashboardId)).get();
	}

	/** The first and last update's seqs, 0 without updates */
	bounds(): { first: number; last: number } {
		const row = this.db
			.select({ first: min(updates.seq), last: max(updates.seq) })
			.from(updates)
			.where(eq(updates.dashboardId, this.dashboardId))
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
			.where(and(eq(updates.dashboardId, this.dashboardId), gt(updates.seq, after)))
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
			.where(and(eq(updates.dashboardId, this.dashboardId), gt(updates.seq, after), lte(updates.seq, through)))
			.orderBy(updates.seq)
			.all();
	}

	/** Add an update after the last. A snapshot replaces the updates through `replacesThrough` in the same write. */
	append(data: Uint8Array, replacesThrough?: number): number {
		const seq = this.bounds().last + 1;
		this.db.transaction((tx) => {
			if (replacesThrough !== undefined) {
				tx.delete(updates)
					.where(and(eq(updates.dashboardId, this.dashboardId), lte(updates.seq, replacesThrough)))
					.run();
			}
			tx.insert(updates).values({ dashboardId: this.dashboardId, seq, data }).run();
		});
		return seq;
	}

	stage(snapshot: Omit<Staged, 'id' | 'dashboardId'>): void {
		this.db
			.insert(staged)
			.values({ ...snapshot, dashboardId: this.dashboardId })
			.onConflictDoUpdate({ target: staged.dashboardId, set: snapshot })
			.run();
	}

	dropStaged(): void {
		this.db.delete(staged).where(eq(staged.dashboardId, this.dashboardId)).run();
	}

	/**
	 * Move to a later epoch, replacing the updates with the snapshot staged for it. Without one, the team secret was
	 * replaced when nobody had it, and nobody can read the updates anymore.
	 */
	advance(epoch: number): void {
		const snapshot = this.staged();
		this.db.transaction((tx) => {
			tx.delete(updates).where(eq(updates.dashboardId, this.dashboardId)).run();
			if (snapshot?.epoch === epoch) {
				tx.insert(updates)
					.values({ dashboardId: this.dashboardId, seq: snapshot.baseSeq + 1, data: snapshot.data })
					.run();
			}
			tx.delete(staged).where(eq(staged.dashboardId, this.dashboardId)).run();
			tx.update(dashboard).set({ epoch }).where(eq(dashboard.dashboardId, this.dashboardId)).run();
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
			tx.insert(dashboard).values({ dashboardId: this.dashboardId, epoch }).onConflictDoNothing().run();
			for (const update of imported) {
				if (update.seq > last) {
					tx.insert(updates)
						.values({ ...update, dashboardId: this.dashboardId })
						.run();
				}
			}
		});
		return true;
	}
}
