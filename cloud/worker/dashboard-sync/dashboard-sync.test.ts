// Tests the dashboard sync object with SQLite from Node and fake WebSockets in place of the Workers runtime
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';
import migrations from './migrations/migrations.js';
import { DashboardStore } from './store';
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test';
import {
	type ClientMessage,
	clockSkew,
	closeCodes,
	decodeServerMessage,
	encodeMessage,
	receiptTtl,
	type ServerMessage,
	ticketTtl,
} from './protocol';
import { signToken, type Ticket, verifyToken } from './tokens';

vi.mock('cloudflare:workers', () => ({
	DurableObject: class {
		protected ctx: unknown;
		protected env: unknown;
		constructor(ctx: unknown, env: unknown) {
			this.ctx = ctx;
			this.env = env;
		}
	},
}));
vi.mock('void/durable', () => ({ defineDurableObject: (definition: object) => definition }));

const secret = 'test secret';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Frame = DistributiveOmit<ServerMessage, 'data'> & { bytes: number[] };

class FakeSocket {
	sent: ServerMessage[] = [];
	caughtUp: Frame[] = [];
	closed: number | undefined;
	private attachment: unknown;
	private readonly open: Set<FakeSocket>;
	constructor(open: Set<FakeSocket>) {
		this.open = open;
	}
	serializeAttachment(value: unknown) {
		this.attachment = structuredClone(value);
	}
	deserializeAttachment() {
		return structuredClone(this.attachment);
	}
	send(frame: Uint8Array) {
		this.sent.push(decodeServerMessage(frame.slice().buffer));
	}
	close(code: number) {
		this.closed = code;
		this.open.delete(this);
	}
	/** Messages sent since the last call, with their data as `bytes` */
	take(): Frame[] {
		return this.sent.splice(0).map((message) => {
			const { data, ...rest } = message as ServerMessage & { data?: Uint8Array };
			return { ...rest, bytes: data ? [...data] : [] };
		});
	}
}

/** Durable Object storage over SQLite from Node, as much of it as Drizzle and the object use */
function fakeState() {
	const db = new DatabaseSync(':memory:');
	const sockets = new Set<FakeSocket>();
	let alarm: number | null = null;
	// The Workers runtime binds and returns blobs as `ArrayBuffer`s
	const toNode = (value: unknown) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value) as SQLInputValue;
	const fromNode = (value: unknown) => (value instanceof Uint8Array ? value.slice().buffer : value);
	return {
		sockets,
		getAlarm: () => alarm,
		ctx: {
			storage: {
				sql: {
					exec(query: string, ...bindings: unknown[]) {
						const statement = db.prepare(query);
						const params = bindings.map(toNode);
						if (statement.columns().length === 0) {
							statement.run(...params);
						}
						const rows = () =>
							statement.columns().length === 0
								? []
								: statement.all(...params).map((row) => Object.values(row).map(fromNode));
						const names = statement.columns().map(({ name }) => name);
						const objects = rows().map((values) => Object.fromEntries(names.map((name, i) => [name, values[i]])));
						const iterator = objects[Symbol.iterator]();
						return {
							toArray: () => objects,
							raw: () => ({ toArray: rows }),
							next: () => iterator.next(),
							[Symbol.iterator]: () => iterator,
						};
					},
				},
				transactionSync<T>(callback: () => T): T {
					db.exec('BEGIN');
					try {
						const result = callback();
						db.exec('COMMIT');
						return result;
					} catch (error) {
						db.exec('ROLLBACK');
						throw error;
					}
				},
				getAlarm: async () => alarm,
				setAlarm: async (time: number) => {
					alarm = time;
				},
				deleteAlarm: async () => {
					alarm = null;
				},
				deleteAll: async () => {
					const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
					for (const { name } of tables) {
						db.exec(`DROP TABLE "${String(name)}"`);
					}
					alarm = null;
				},
			},
			acceptWebSocket: (socket: FakeSocket) => sockets.add(socket),
			getWebSockets: () => [...sockets],
		},
	};
}

let created: FakeSocket[];

beforeEach(() => {
	vi.useFakeTimers({ now: Date.parse('2027-01-09T12:00:00Z') });
	created = [];
	// A 101 response, which only the Workers runtime can make
	vi.stubGlobal(
		'Response',
		class extends Response {
			constructor(body: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
				super(body, init?.status === 101 ? { status: 200 } : init);
			}
		},
	);
	vi.stubGlobal(
		'WebSocketPair',
		class {
			0: object = {};
			1: FakeSocket;
			constructor() {
				this[1] = new FakeSocket(state.sockets);
				created.push(this[1]);
			}
		},
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

let state: ReturnType<typeof fakeState>;

function signTicket(ticket: Partial<Ticket>, issued = Date.now()) {
	return signToken(
		secret,
		'ticket',
		{
			teamId: 'team',
			dashboardId: 'dashboard',
			membershipId: 'alice',
			epoch: 1,
			encrypted: false,
			admin: false,
			...ticket,
		},
		issued,
	);
}

async function setup(source?: unknown) {
	state = fakeState();
	const { default: DashboardSync } = await import('../durable-objects/dashboard-sync');
	const DashboardSyncObject = (DashboardSync as unknown as { class: new (ctx: unknown, env: unknown) => never }).class;
	const object = new DashboardSyncObject(state.ctx, {
		DASHBOARD_SYNC_SECRET: secret,
		DASHBOARD_SYNC: { getByName: () => source },
	}) as {
		fetch(request: Request): Promise<Response>;
		webSocketMessage(socket: FakeSocket, message: ArrayBuffer): Promise<void>;
		alarm(): Promise<void>;
		freezePage(after: number): {
			updates: { seq: number; data: Uint8Array }[];
			last: number;
			epoch: number | undefined;
		};
		backfill(teamId: string, id: string, epoch: number, apply: boolean): Promise<boolean>;
		deleteTeam(before: number): void;
		agentAppend(
			epoch: number,
			issued: number,
			data: Uint8Array,
			teamId: string | undefined,
			id: string,
		): Promise<{ refused?: string }>;
		revoke(membershipId: string): void;
		deleteDashboard(before: number): Promise<void>;
		importUpdates(epoch: number, updates: { seq: number; data: Uint8Array }[]): boolean;
	};

	/** Connect with a ticket, issued at `issued` */
	async function connect(ticket: Partial<Ticket> = {}, issued = Date.now()) {
		const { token } = await signTicket(ticket, issued);
		const response = await object.fetch(new Request(`https://sync.test/dashboard-sync/dashboard?ticket=${token}`));
		expect(response.status).toBe(200);
		return created.at(-1)!;
	}

	/** Send a message, with `data` from `bytes` */
	async function send(socket: FakeSocket, message: DistributiveOmit<ClientMessage, 'data'>, bytes?: number[]) {
		const frame = encodeMessage({ ...message, ...(bytes && { data: new Uint8Array(bytes) }) } as ClientMessage);
		await object.webSocketMessage(socket, frame.slice().buffer);
		return socket.take();
	}

	/** Connect and catch up, keeping what's sent in `caughtUp` */
	async function join(ticket: Partial<Ticket> = {}, after = 0) {
		const socket = await connect(ticket);
		socket.caughtUp = await send(socket, { type: 'hello', after });
		return socket;
	}

	async function team(epoch = 1) {
		const { token } = await signToken(secret, 'team', {
			teamId: 'team',
			membershipId: 'alice',
			admin: true,
			encrypted: false,
			epoch,
		});
		await object.fetch(new Request('https://sync.test/dashboard-sync/team?ticket=' + token));
		return created.at(-1)!;
	}
	return { object, connect, send, join, team };
}

test('a device catches up from its cursor, then gets other devices’ updates as they’re added', async () => {
	const { send, join, connect } = await setup();
	const alice = await join();
	for (const [id, byte] of [1, 2, 3].entries()) {
		await expect(send(alice, { type: 'push', id }, [byte])).resolves.toEqual([
			{ type: 'ack', id, seq: id + 1, compact: false, bytes: [] },
		]);
	}
	const bob = await connect({ membershipId: 'bob' });
	await expect(send(bob, { type: 'hello', after: 1 })).resolves.toEqual([
		{ type: 'update', seq: 2, bytes: [2] },
		{ type: 'update', seq: 3, bytes: [3] },
		{ type: 'ready', seq: 3, compact: false, bytes: [] },
	]);
	await send(alice, { type: 'push', id: 9 }, [4]);
	expect(bob.take()).toEqual([{ type: 'update', seq: 4, bytes: [4] }]);
	// A device that hasn't caught up gets new updates when it does
	const carol = await connect({ membershipId: 'carol' });
	await send(alice, { type: 'push', id: 10 }, [5]);
	expect(carol.take()).toEqual([]);
	await expect(send(carol, { type: 'push', id: 1 }, [6])).resolves.toEqual([
		{ type: 'error', id: 1, code: 'invalid', bytes: [] },
	]);
});

test('catching up comes in pages a device asks for, with at least one update each', async () => {
	const { send, join } = await setup();
	const alice = await join();
	const big = (byte: number) => Array.from({ length: 3 * 1024 * 1024 }, () => byte);
	for (const id of [1, 2]) {
		await send(alice, { type: 'push', id }, big(id));
	}
	await send(alice, { type: 'push', id: 3 }, [3]);
	const bob = await join({ membershipId: 'bob' });
	const summary = (frames: { type: string; seq?: number; bytes: number[] }[]) =>
		frames.map(({ type, seq, bytes }) => [type, seq, bytes.length]);
	expect(summary(bob.caughtUp)).toEqual([
		['update', 1, 3 * 1024 * 1024],
		['page', 1, 0],
	]);
	expect(summary(await send(bob, { type: 'hello', after: 1 }))).toEqual([
		['update', 2, 3 * 1024 * 1024],
		['update', 3, 1],
		['ready', 3, 0],
	]);
});

test('a snapshot replaces the updates it covers, and devices behind it still get everything', async () => {
	const { send, join } = await setup();
	const alice = await join();
	let reply: unknown[] = [];
	for (let id = 1; id <= 51; id++) {
		reply = await send(alice, { type: 'push', id }, [id]);
	}
	// The 51st update is 50 after the first
	expect(reply).toEqual([{ type: 'ack', id: 51, seq: 51, compact: true, bytes: [] }]);
	await expect(send(alice, { type: 'push', id: 52, replacesThrough: 52 }, [0])).resolves.toEqual([
		{ type: 'error', id: 52, code: 'invalid', bytes: [] },
	]);
	// A snapshot from a device that pulled through 50 keeps update 51
	await expect(send(alice, { type: 'push', id: 53, replacesThrough: 50 }, [99])).resolves.toEqual([
		{ type: 'ack', id: 53, seq: 52, compact: false, bytes: [] },
	]);
	const behind = await join({ membershipId: 'bob' }, 30);
	expect(behind.caughtUp).toEqual([
		{ type: 'update', seq: 51, bytes: [51] },
		{ type: 'update', seq: 52, bytes: [99] },
		{ type: 'ready', seq: 52, compact: false, bytes: [] },
	]);
});

test('uploads are refused when they’re too large or not encrypted for an encrypted team', async () => {
	const { send, join } = await setup();
	const alice = await join({ encrypted: true });
	await expect(send(alice, { type: 'push', id: 1 }, [1, 2, 3])).resolves.toEqual([
		{ type: 'error', id: 1, code: 'invalid', bytes: [] },
	]);
	expect(
		(
			await send(
				alice,
				{ type: 'push', id: 2 },
				Array.from({ length: 7_900_001 }, () => 0),
			)
		)[0]?.type,
	).toBe('error');
	await expect(
		send(
			alice,
			{ type: 'push', id: 3 },
			Array.from({ length: 28 }, () => 0),
		),
	).resolves.toMatchObject([{ type: 'ack', seq: 1 }]);
});

test('an encryption change pauses uploads, then swaps in the staged snapshot for the next epoch', async () => {
	const { send, join, connect } = await setup();
	const admin = await join({ admin: true });
	const member = await join({ membershipId: 'bob' });
	await send(member, { type: 'push', id: 1 }, [1]);
	await send(member, { type: 'push', id: 2 }, [2]);
	admin.take();

	await expect(send(member, { type: 'stage', id: 3, baseSeq: 2 }, [9])).resolves.toEqual([
		{ type: 'error', id: 3, code: 'forbidden', bytes: [] },
	]);
	await expect(send(admin, { type: 'stage', id: 1, baseSeq: 1 }, [9])).resolves.toEqual([
		{ type: 'error', id: 1, code: 'stale', bytes: [] },
	]);
	const [staged] = await send(admin, { type: 'stage', id: 2, baseSeq: 2 }, [9]);
	expect(staged).toMatchObject({ type: 'staged', id: 2 });
	await expect(verifyToken(secret, 'receipt', (staged as { receipt: string }).receipt)).resolves.toEqual({
		teamId: 'team',
		dashboardId: 'dashboard',
		epoch: 2,
		baseSeq: 2,
		issued: Date.now(),
		expires: Date.now() + receiptTtl,
	});
	// Uploads wait, so the snapshot stays complete, even from a ticket Convex issued after staging
	await expect(send(member, { type: 'push', id: 4 }, [3])).resolves.toEqual([
		{ type: 'error', id: 4, code: 'rotating', bytes: [] },
	]);
	vi.advanceTimersByTime(receiptTtl);
	const late = await join({ membershipId: 'carol' });
	await expect(send(late, { type: 'push', id: 1 }, [3])).resolves.toMatchObject([{ code: 'rotating' }]);

	// Convex accepted the receipt: the first ticket for epoch 2 swaps in the snapshot and closes epoch 1's connections
	const next = await join({ epoch: 2, membershipId: 'bob' });
	expect(next.caughtUp).toEqual([
		{ type: 'update', seq: 3, bytes: [9] },
		{ type: 'ready', seq: 3, compact: false, bytes: [] },
	]);
	expect([admin.closed, member.closed, late.closed]).toEqual([closeCodes.epoch, closeCodes.epoch, closeCodes.epoch]);
	const old = await connect();
	await send(old, { type: 'hello', after: 0 });
	expect(old.closed).toBe(closeCodes.epoch);
});

test('an encryption change Convex didn’t accept is dropped once a later ticket proves it', async () => {
	const { send, join } = await setup();
	const admin = await join({ admin: true });
	await send(admin, { type: 'stage', id: 1, baseSeq: 0 }, [9]);
	vi.advanceTimersByTime(receiptTtl + clockSkew);
	const member = await join({ membershipId: 'bob' });
	await expect(send(member, { type: 'push', id: 1 }, [1])).resolves.toMatchObject([{ code: 'rotating' }]);
	// Tickets count whole seconds
	vi.advanceTimersByTime(1000);
	const later = await join({ membershipId: 'carol' });
	await expect(send(later, { type: 'push', id: 1 }, [1])).resolves.toMatchObject([{ type: 'ack', seq: 1 }]);
	// The staged snapshot is gone, so a later epoch starts empty
	const next = await join({ epoch: 2 });
	expect(next.caughtUp).toEqual([{ type: 'ready', seq: 0, compact: false, bytes: [] }]);
});

test('a removed member’s connections close, and their tickets are refused', async () => {
	const { object, send, join, connect } = await setup();
	const alice = await join();
	const bob = await join({ membershipId: 'bob' });
	object.revoke('bob');
	expect([alice.closed, bob.closed]).toEqual([undefined, closeCodes.revoked]);
	const again = await connect({ membershipId: 'bob' });
	await send(again, { type: 'hello', after: 0 });
	expect(again.closed).toBe(closeCodes.revoked);
	// A refreshed ticket can't change who the connection is
	await send(alice, { type: 'refresh', ticket: 'forged.ticket.signature' });
	expect(alice.closed).toBe(closeCodes.invalid);
});

test('a connection closes when its ticket expires without a refresh', async () => {
	const { object, send, connect } = await setup();
	const now = Date.now();
	// Issued so they expire a second from now
	const alice = await connect({}, now - ticketTtl + 1000);
	await send(alice, { type: 'hello', after: 0 });
	const bob = await connect({ membershipId: 'bob' }, now - ticketTtl + 1000);
	await send(bob, { type: 'hello', after: 0 });
	expect(state.getAlarm()).toBe(now + 1000);
	const { token: refreshed } = await signTicket({ membershipId: 'bob' }, now - ticketTtl + 5000);
	await send(bob, { type: 'refresh', ticket: refreshed });
	vi.advanceTimersByTime(1000);
	await object.alarm();
	expect([alice.closed, bob.closed]).toEqual([closeCodes.expired, undefined]);
	expect(state.getAlarm()).toBe(now + 5000);
});

test('deleting keeps a copy stored under a later epoch', async () => {
	const { object, send, join } = await setup();
	const alice = await join();
	await send(alice, { type: 'push', id: 1 }, [1]);
	await object.deleteDashboard(1);
	expect(alice.closed).toBeUndefined();
	await object.deleteDashboard(2);
	expect(alice.closed).toBe(closeCodes.deleted);
	const reupload = await join({ epoch: 2 });
	expect(reupload.caughtUp).toEqual([{ type: 'ready', seq: 0, compact: false, bytes: [] }]);
	await send(reupload, { type: 'push', id: 1 }, [2]);
	await object.deleteDashboard(2);
	expect(reupload.closed).toBeUndefined();
});

test('imported updates keep their seqs, and importing again skips them', async () => {
	const { object, join } = await setup();
	const updates = [
		{ seq: 4, data: new Uint8Array([4]) },
		{ seq: 7, data: new Uint8Array([7]) },
	];
	expect(object.importUpdates(1, updates)).toBe(true);
	expect(object.importUpdates(1, [...updates, { seq: 8, data: new Uint8Array([8]) }])).toBe(true);
	expect(object.importUpdates(2, updates)).toBe(false);
	const alice = await join({}, 4);
	expect(alice.caughtUp).toEqual([
		{ type: 'update', seq: 7, bytes: [7] },
		{ type: 'update', seq: 8, bytes: [8] },
		{ type: 'ready', seq: 8, compact: false, bytes: [] },
	]);
});

async function subscribe(ids: string[], after: number[], epoch = 1, migrate = false): Promise<ClientMessage> {
	const { token } = await signToken(secret, 'directory', {
		teamId: 'team',
		epoch,
		dashboards: ids.map((id) => ({ id, migrate })),
	});
	return { type: 'subscribe', directory: token, after };
}

test('one team socket keeps dashboard cursors, snapshots and live edits separate', async () => {
	const { object, team, send } = await setup();
	const alice = await team();
	const bob = await team();
	await send(alice, await subscribe(['a', 'b'], [0, 0]));
	for (const dashboardId of ['a', 'b']) {
		await expect(send(alice, { type: 'push', dashboardId, id: 1 }, [1])).resolves.toMatchObject([{ seq: 1 }]);
	}
	await send(alice, { type: 'push', dashboardId: 'a', id: 2, replacesThrough: 1 }, [2]);
	await expect(send(bob, await subscribe(['a', 'b'], [1, 0]))).resolves.toMatchObject([
		{ type: 'update', dashboardId: 'a', seq: 2, bytes: [2] },
		{ type: 'ready', dashboardId: 'a', seq: 2 },
		{ type: 'update', dashboardId: 'b', seq: 1, bytes: [1] },
		{ type: 'ready', dashboardId: 'b', seq: 1 },
	]);
	await send(alice, { type: 'push', dashboardId: 'b', id: 3 }, [3]);
	expect(bob.take()).toMatchObject([{ dashboardId: 'b', seq: 2, bytes: [3], live: true }]);
	await object.agentAppend(1, Date.now(), Uint8Array.of(4), undefined, 'a');
	expect(bob.take()).toMatchObject([{ dashboardId: 'a', seq: 3, bytes: [4], live: true }]);
	object.revoke('alice');
	expect([alice.closed, bob.closed]).toEqual([closeCodes.revoked, closeCodes.revoked]);
});

test('cutover freezes the source, preserves its staged encrypted snapshot and never replays over new writes', async () => {
	const old = await setup();
	const admin = await old.join({ admin: true });
	await old.send(admin, { type: 'push', id: 1 }, [1]);
	const snapshot = Array.from({ length: 40 }, (_, i) => i);
	await old.send(admin, { type: 'stage', id: 2, baseSeq: 1 }, snapshot);
	const { object, team, send } = await setup(old.object);
	const socket = await team(2);
	await expect(send(socket, await subscribe(['a'], [1], 2, true))).resolves.toMatchObject([
		{ type: 'update', seq: 2, bytes: snapshot },
		{ type: 'ready', seq: 2 },
	]);
	expect(admin.closed).toBe(closeCodes.deleted);
	expect(old.object.importUpdates(1, [{ seq: 3, data: Uint8Array.of(99) }])).toBe(false);
	await send(socket, { type: 'push', id: 3, dashboardId: 'a' }, [4]);
	await expect(object.backfill('team', 'a', 2, true)).resolves.toBe(true);
	object.deleteTeam(2);
	await expect(send(await team(2), await subscribe(['a'], [2], 2, true))).resolves.toMatchObject([
		{ type: 'update', seq: 3, bytes: [4] },
		{ type: 'ready', seq: 3 },
	]);
	object.deleteTeam(3);
	expect(socket.closed).toBe(closeCodes.deleted);
	const stale = await team(2);
	await send(stale, await subscribe(['a'], [0], 2, true));
	expect(stale.closed).toBe(closeCodes.epoch);
});

test('backfill resumes after the last verified page and audits without calling the old object', async () => {
	const freezePage = vi
		.fn()
		.mockResolvedValueOnce({ updates: [{ seq: 5, data: Uint8Array.of(5) }], last: 8, epoch: 1 })
		.mockRejectedValueOnce(new Error('Interrupted'))
		.mockResolvedValueOnce({ updates: [{ seq: 8, data: Uint8Array.of(8) }], last: 8, epoch: 1 });
	const { object, team, send } = await setup({ freezePage });
	await expect(object.backfill('team', 'a', 1, true)).rejects.toThrow('Interrupted');
	expect(await object.backfill('team', 'a', 1, false)).toBe(false);
	expect(await object.backfill('team', 'a', 1, true)).toBe(true);
	expect(freezePage.mock.calls).toEqual([[0], [5], [5]]);
	await expect(send(await team(), await subscribe(['a'], [5], 1, true))).resolves.toMatchObject([
		{ seq: 8, bytes: [8] },
		{ type: 'ready', seq: 8 },
	]);
});

test('the schema upgrade keeps original sequence numbers, staged snapshots and revocations', () => {
	const storage = fakeState().ctx.storage as unknown as DurableObjectStorage;
	const init = '20261205084938_init';
	migrate(drizzle(storage), { migrations: { [init]: migrations.migrations[init]! } });
	storage.sql.exec('INSERT INTO dashboard(id,epoch) VALUES(0,3)');
	storage.sql.exec("INSERT INTO updates(seq,data) VALUES(42,x'0102')");
	storage.sql.exec("INSERT INTO staged(id,epoch,base_seq,staged_at,data) VALUES(0,4,42,100,x'0304')");
	storage.sql.exec("INSERT INTO revoked(membership_id) VALUES('bob')");
	const original = new DashboardStore(storage);
	original.migrate();
	expect(original.epoch()).toBe(3);
	expect(original.page(41)).toMatchObject([{ seq: 42, data: Uint8Array.of(1, 2) }]);
	expect(original.staged()).toMatchObject({ epoch: 4, baseSeq: 42, stagedAt: 100, data: Uint8Array.of(3, 4) });
	expect(original.isRevoked('bob')).toBe(true);
});
