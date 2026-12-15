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
		'team',
		{
			teamId: 'team',
			membershipId: 'alice',
			epoch: 1,
			encrypted: false,
			admin: false,
			...ticket,
		},
		issued,
	);
}

async function setup() {
	state = fakeState();
	const { default: DashboardSync } = await import('../durable-objects/dashboard-sync');
	const DashboardSyncObject = (DashboardSync as unknown as { class: new (ctx: unknown, env: unknown) => never }).class;
	const object = new DashboardSyncObject(state.ctx, {
		DASHBOARD_SYNC_SECRET: secret,
	}) as {
		fetch(request: Request): Promise<Response>;
		webSocketMessage(socket: FakeSocket, message: ArrayBuffer): Promise<void>;
		alarm(): Promise<void>;
		deleteTeam(before: number): void;
		agentAppend(epoch: number, issued: number, data: Uint8Array, id: string): Promise<{ refused?: string }>;
		revoke(membershipId: string): void;
	};

	/** Connect with a ticket, issued at `issued` */
	async function connect(ticket: Partial<Ticket> = {}, issued = Date.now()) {
		const { token } = await signTicket(ticket, issued);
		const response = await object.fetch(new Request(`https://sync.test/dashboard-sync/team?ticket=${token}`));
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
		socket.caughtUp = await send(socket, await subscribe(['dashboard'], [after], ticket.epoch));
		return socket;
	}

	return { object, connect, send, join };
}

test('a device catches up from its cursor, then gets other devices’ updates as they’re added', async () => {
	const { send, join, connect } = await setup();
	const alice = await join();
	for (const [id, byte] of [1, 2, 3].entries()) {
		await expect(send(alice, { type: 'push', dashboardId: 'dashboard', id }, [byte])).resolves.toEqual([
			{ type: 'ack', id, seq: id + 1, compact: false, bytes: [] },
		]);
	}
	const bob = await connect({ membershipId: 'bob' });
	await expect(send(bob, { type: 'hello', dashboardId: 'dashboard', after: 1 })).resolves.toEqual([
		{ type: 'update', dashboardId: 'dashboard', seq: 2, bytes: [2] },
		{ type: 'update', dashboardId: 'dashboard', seq: 3, bytes: [3] },
		{ type: 'ready', dashboardId: 'dashboard', seq: 3, compact: false, bytes: [] },
	]);
	await send(alice, { type: 'push', dashboardId: 'dashboard', id: 9 }, [4]);
	expect(bob.take()).toEqual([{ type: 'update', dashboardId: 'dashboard', seq: 4, live: true, bytes: [4] }]);
	// A device that hasn't caught up gets new updates when it does
	const carol = await connect({ membershipId: 'carol' });
	await send(alice, { type: 'push', dashboardId: 'dashboard', id: 10 }, [5]);
	expect(carol.take()).toEqual([]);
	await expect(send(carol, { type: 'push', dashboardId: 'dashboard', id: 1 }, [6])).resolves.toEqual([
		{ type: 'error', id: 1, code: 'invalid', bytes: [] },
	]);
});

test('catching up comes in pages a device asks for, with at least one update each', async () => {
	const { send, join } = await setup();
	const alice = await join();
	const big = (byte: number) => Array.from({ length: 3 * 1024 * 1024 }, () => byte);
	for (const id of [1, 2]) {
		await send(alice, { type: 'push', dashboardId: 'dashboard', id }, big(id));
	}
	await send(alice, { type: 'push', dashboardId: 'dashboard', id: 3 }, [3]);
	const bob = await join({ membershipId: 'bob' });
	const summary = (frames: { type: string; seq?: number; bytes: number[] }[]) =>
		frames.map(({ type, seq, bytes }) => [type, seq, bytes.length]);
	expect(summary(bob.caughtUp)).toEqual([
		['update', 1, 3 * 1024 * 1024],
		['page', 1, 0],
	]);
	expect(summary(await send(bob, { type: 'hello', dashboardId: 'dashboard', after: 1 }))).toEqual([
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
		reply = await send(alice, { type: 'push', dashboardId: 'dashboard', id }, [id]);
	}
	// The 51st update is 50 after the first
	expect(reply).toEqual([{ type: 'ack', id: 51, seq: 51, compact: true, bytes: [] }]);
	await expect(
		send(alice, { type: 'push', dashboardId: 'dashboard', id: 52, replacesThrough: 52 }, [0]),
	).resolves.toEqual([{ type: 'error', id: 52, code: 'invalid', bytes: [] }]);
	// A snapshot from a device that pulled through 50 keeps update 51
	await expect(
		send(alice, { type: 'push', dashboardId: 'dashboard', id: 53, replacesThrough: 50 }, [99]),
	).resolves.toEqual([{ type: 'ack', id: 53, seq: 52, compact: false, bytes: [] }]);
	const behind = await join({ membershipId: 'bob' }, 30);
	expect(behind.caughtUp).toEqual([
		{ type: 'update', dashboardId: 'dashboard', seq: 51, bytes: [51] },
		{ type: 'update', dashboardId: 'dashboard', seq: 52, bytes: [99] },
		{ type: 'ready', dashboardId: 'dashboard', seq: 52, compact: false, bytes: [] },
	]);
});

test('uploads are refused when they’re too large or not encrypted for an encrypted team', async () => {
	const { send, join } = await setup();
	const alice = await join({ encrypted: true });
	await expect(send(alice, { type: 'push', dashboardId: 'dashboard', id: 1 }, [1, 2, 3])).resolves.toEqual([
		{ type: 'error', id: 1, code: 'invalid', bytes: [] },
	]);
	expect(
		(
			await send(
				alice,
				{ type: 'push', dashboardId: 'dashboard', id: 2 },
				Array.from({ length: 7_900_001 }, () => 0),
			)
		)[0]?.type,
	).toBe('error');
	await expect(
		send(
			alice,
			{ type: 'push', dashboardId: 'dashboard', id: 3 },
			Array.from({ length: 28 }, () => 0),
		),
	).resolves.toMatchObject([{ type: 'ack', seq: 1 }]);
});

test('an encryption change pauses uploads, then swaps in the staged snapshot for the next epoch', async () => {
	const { send, join, connect } = await setup();
	const admin = await join({ admin: true });
	const member = await join({ membershipId: 'bob' });
	await send(member, { type: 'push', dashboardId: 'dashboard', id: 1 }, [1]);
	await send(member, { type: 'push', dashboardId: 'dashboard', id: 2 }, [2]);
	admin.take();

	await expect(send(member, { type: 'stage', dashboardId: 'dashboard', id: 3, baseSeq: 2 }, [9])).resolves.toEqual([
		{ type: 'error', id: 3, code: 'forbidden', bytes: [] },
	]);
	await expect(send(admin, { type: 'stage', dashboardId: 'dashboard', id: 1, baseSeq: 1 }, [9])).resolves.toEqual([
		{ type: 'error', id: 1, code: 'stale', bytes: [] },
	]);
	const [staged] = await send(admin, { type: 'stage', dashboardId: 'dashboard', id: 2, baseSeq: 2 }, [9]);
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
	await expect(send(member, { type: 'push', dashboardId: 'dashboard', id: 4 }, [3])).resolves.toEqual([
		{ type: 'error', id: 4, code: 'rotating', bytes: [] },
	]);
	vi.advanceTimersByTime(receiptTtl);
	const late = await join({ membershipId: 'carol' });
	await expect(send(late, { type: 'push', dashboardId: 'dashboard', id: 1 }, [3])).resolves.toMatchObject([
		{ code: 'rotating' },
	]);

	// Convex accepted the receipt: the first ticket for epoch 2 swaps in the snapshot and closes epoch 1's connections
	const next = await join({ epoch: 2, membershipId: 'bob' });
	expect(next.caughtUp).toEqual([
		{ type: 'update', dashboardId: 'dashboard', seq: 3, bytes: [9] },
		{ type: 'ready', dashboardId: 'dashboard', seq: 3, compact: false, bytes: [] },
	]);
	expect([admin.closed, member.closed, late.closed]).toEqual([closeCodes.epoch, closeCodes.epoch, closeCodes.epoch]);
	const old = await connect();
	await send(old, { type: 'hello', dashboardId: 'dashboard', after: 0 });
	expect(old.closed).toBe(closeCodes.epoch);
});

test('an encryption change Convex didn’t accept is dropped once a later ticket proves it', async () => {
	const { send, join } = await setup();
	const admin = await join({ admin: true });
	await send(admin, { type: 'stage', dashboardId: 'dashboard', id: 1, baseSeq: 0 }, [9]);
	vi.advanceTimersByTime(receiptTtl + clockSkew);
	const member = await join({ membershipId: 'bob' });
	await expect(send(member, { type: 'push', dashboardId: 'dashboard', id: 1 }, [1])).resolves.toMatchObject([
		{ code: 'rotating' },
	]);
	// Tickets count whole seconds
	vi.advanceTimersByTime(1000);
	const later = await join({ membershipId: 'carol' });
	await expect(send(later, { type: 'push', dashboardId: 'dashboard', id: 1 }, [1])).resolves.toMatchObject([
		{ type: 'ack', seq: 1 },
	]);
	// The staged snapshot is gone, so a later epoch starts empty
	const next = await join({ epoch: 2 });
	expect(next.caughtUp).toEqual([{ type: 'ready', dashboardId: 'dashboard', seq: 0, compact: false, bytes: [] }]);
});

test('a removed member’s connections close, and their tickets are refused', async () => {
	const { object, send, join, connect } = await setup();
	const alice = await join();
	const bob = await join({ membershipId: 'bob' });
	object.revoke('bob');
	expect([alice.closed, bob.closed]).toEqual([undefined, closeCodes.revoked]);
	const again = await connect({ membershipId: 'bob' });
	await send(again, { type: 'hello', dashboardId: 'dashboard', after: 0 });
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
	await send(alice, await subscribe(['dashboard'], [0]));
	const bob = await connect({ membershipId: 'bob' }, now - ticketTtl + 1000);
	await send(bob, { type: 'hello', dashboardId: 'dashboard', after: 0 });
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
	await send(alice, { type: 'push', dashboardId: 'dashboard', id: 1 }, [1]);
	object.deleteTeam(1);
	expect(alice.closed).toBeUndefined();
	object.deleteTeam(2);
	expect(alice.closed).toBe(closeCodes.deleted);
	const reupload = await join({ epoch: 2 });
	expect(reupload.caughtUp).toEqual([{ type: 'ready', dashboardId: 'dashboard', seq: 0, compact: false, bytes: [] }]);
	await send(reupload, { type: 'push', dashboardId: 'dashboard', id: 1 }, [2]);
	object.deleteTeam(2);
	expect(reupload.closed).toBeUndefined();
});

async function subscribe(ids: string[], after: number[], epoch = 1): Promise<ClientMessage> {
	const { token } = await signToken(secret, 'directory', {
		teamId: 'team',
		epoch,
		dashboards: ids.map((id) => ({ id })),
	});
	return { type: 'subscribe', directory: token, after };
}

test('a connected device cannot write to the team epoch or an unregistered dashboard', async () => {
	const { join, send } = await setup();
	for (const dashboardId of ['', 'unknown']) {
		const device = await join();
		await send(device, { type: 'push', dashboardId, id: 1 }, [1]);
		expect(device.closed).toBe(closeCodes.invalid);
	}
});

test('one team socket keeps dashboard cursors, snapshots and live edits separate', async () => {
	const { object, connect, send } = await setup();
	const alice = await connect();
	const bob = await connect();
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
	await object.agentAppend(1, Date.now(), Uint8Array.of(4), 'a');
	expect(bob.take()).toMatchObject([{ dashboardId: 'a', seq: 3, bytes: [4], live: true }]);
	object.revoke('alice');
	expect([alice.closed, bob.closed]).toEqual([closeCodes.revoked, closeCodes.revoked]);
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
