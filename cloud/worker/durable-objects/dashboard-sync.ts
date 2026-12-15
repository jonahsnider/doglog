/// <reference types="void/env" />
// One object per team. It keeps each dashboard's updates in order as opaque bytes and sends them to connected
// devices: every update after the device's cursor, then each new one as it's added. Studio merges them with Loro, see
// `studio/src/cloud/cloud-sync.ts`. Convex owns teams and membership, and vouches for each connection with a ticket,
// see `cloud/convex/cloudDashboards.ts`. How tickets change the dashboard's epoch is in `dashboard-sync/admission.ts`.
import { DurableObject } from 'cloudflare:workers';
import { defineDurableObject } from 'void/durable';
import { type Admission, admit } from '../dashboard-sync/admission';
import {
	type ClientMessage,
	closeCodes,
	decodeClientMessage,
	encodeMessage,
	type ServerMessage,
	ticketTtl,
} from '../dashboard-sync/protocol';
import { DashboardStore, maxPageBytes } from '../dashboard-sync/store';
import { signToken, type Ticket, verifyToken } from '../dashboard-sync/tokens';

/** Leaves room under SQLite's 8 MB row limit */
export const maxUpdateLength = 7_900_000;
/** Ask for a snapshot once a dashboard keeps this many updates after its oldest */
const compactAfter = 50;
/** AES-GCM's IV and tag */
const minEncryptedLength = 12 + 16;

export interface Env {
	DASHBOARD_SYNC_SECRET: string;
	DASHBOARD_SYNC: DurableObjectNamespace<DashboardSyncObject>;
}

interface Attachment {
	ticket: Ticket;
	/** Whether the device caught up, so it's sent new updates */
	ready: boolean;
}

type Message<T extends ClientMessage['type']> = Extract<ClientMessage, { type: T }>;

class DashboardSyncObject extends DurableObject<Env> {
	private readonly store = new DashboardStore(this.ctx.storage);

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		this.store.migrate();
	}

	private sockets(): { socket: WebSocket; attachment: Attachment }[] {
		return this.ctx.getWebSockets().map((socket) => ({ socket, attachment: socket.deserializeAttachment() }));
	}

	private send(socket: WebSocket, message: ServerMessage): void {
		socket.send(encodeMessage(message));
	}

	private closeOlder(epoch: number) {
		for (const other of this.sockets()) {
			if (other.attachment.ticket.epoch < epoch) other.socket.close(closeCodes.epoch, 'Epoch changed');
		}
	}

	private compactDue(store: DashboardStore): boolean {
		const { first, last } = store.bounds();
		return last - first >= compactAfter;
	}

	/** Check a ticket, moving the dashboard to its epoch when it's accepted, see `admission.ts` */
	private applyAdmission(ticket: Ticket, store: DashboardStore): Admission {
		if (this.store.isFrozen()) return { refused: closeCodes.deleted };
		const floor = store === this.store ? undefined : this.store.epoch();
		if (floor !== undefined && floor > ticket.epoch) return { refused: closeCodes.epoch };
		const admission = admit(
			ticket,
			{
				epoch: store.epoch(),
				stagedAt: store.stagedAt(),
				revoked: this.store.isRevoked(ticket.membershipId),
			},
			Date.now(),
		);
		if (admission.refused !== undefined) {
			return admission;
		}
		// The empty ID is the team epoch floor, or the original dashboard on an old object.
		if (store !== this.store && (floor === undefined || floor < ticket.epoch)) {
			this.store.setEpoch(ticket.epoch);
			this.closeOlder(ticket.epoch);
		}
		switch (admission.change) {
			case 'initialize':
				store.setEpoch(ticket.epoch);
				break;
			case 'advance':
				store.advance(ticket.epoch);
				this.closeOlder(ticket.epoch);
				break;
			case 'drop-staged':
				store.dropStaged();
				break;
		}
		return admission;
	}

	/** Check a ticket, moving the dashboard to its epoch. Returns whether it's accepted, closing the socket if not. */
	private admit(socket: WebSocket, ticket: Ticket, store: DashboardStore): boolean {
		const admission = this.applyAdmission(ticket, store);
		if (admission.refused !== undefined) {
			socket.close(admission.refused, 'Refused');
			return false;
		}
		return true;
	}

	override async fetch(request: Request): Promise<Response> {
		const token = new URL(request.url).searchParams.get('ticket') ?? '';
		const ticket: Ticket | undefined =
			(await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'team', token)) ??
			(await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'ticket', token));
		if (!ticket || this.store.isFrozen()) {
			return new Response('Invalid ticket', { status: 401 });
		}
		const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
		this.ctx.acceptWebSocket(server);
		server.serializeAttachment({ ticket, ready: false } satisfies Attachment);
		// A refused ticket is closed when the device says hello, so it sees why. Closing it before the upgrade response is
		// sent delays the close by 10 seconds.
		const alarm = await this.ctx.storage.getAlarm();
		if (alarm === null || alarm > ticket.expires) {
			await this.ctx.storage.setAlarm(ticket.expires);
		}
		return new Response(null, { status: 101, webSocket: client });
	}

	override async webSocketMessage(socket: WebSocket, frame: string | ArrayBuffer): Promise<void> {
		const attachment: Attachment = socket.deserializeAttachment();
		const message = typeof frame === 'string' ? undefined : decodeClientMessage(frame);
		if (!message) {
			socket.close(closeCodes.invalid, 'Invalid message');
			return;
		}
		if (message.type === 'refresh') {
			await this.refresh(socket, attachment, message);
			return;
		}
		const { ticket } = attachment;
		if (message.type === 'subscribe') {
			const directory = await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'directory', message.directory);
			if (
				ticket.dashboardId !== undefined ||
				directory?.teamId !== ticket.teamId ||
				directory.epoch !== ticket.epoch ||
				directory.dashboards.length !== message.after.length
			) {
				socket.close(closeCodes.invalid, 'Invalid directory');
				return;
			}
			if (!this.admit(socket, ticket, this.store)) return;
			// Bound a fresh device's backlog across dashboards, not just within each one.
			let bytes = 0;
			const start = message.start ?? 0;
			for (let index = start; index < directory.dashboards.length; index++) {
				const { id, migrate } = directory.dashboards[index]!;
				if (bytes >= maxPageBytes || index - start >= 128) {
					this.send(socket, { type: 'more', dashboardId: id, start: index });
					return;
				}
				const store = this.store.forDashboard(id);
				if (migrate && store.epoch() === undefined) {
					try {
						await this.copy(ticket.teamId, store, ticket.epoch);
					} catch (error) {
						socket.close(4010, 'Retry dashboard migration');
						throw error;
					}
				}
				if (!this.admit(socket, ticket, store)) return;
				bytes += this.hello(socket, attachment, store, message.after[index]!);
			}
			return;
		}
		const store =
			ticket.dashboardId !== undefined
				? this.store
				: message.dashboardId
					? this.store.forDashboard(message.dashboardId)
					: undefined;
		if (!store || (store !== this.store && store.epoch() === undefined)) {
			socket.close(closeCodes.invalid, 'Unknown dashboard');
			return;
		}
		if (!this.admit(socket, ticket, store)) return;
		switch (message.type) {
			case 'hello':
				this.hello(socket, attachment, store, message.after);
				return;
			case 'push':
				this.push(socket, attachment, store, message);
				return;
			case 'stage':
				await this.stage(socket, attachment, store, message);
				return;
		}
	}

	/** The source becomes read-only in the same turn that reads the first page. */
	freezePage(after: number) {
		if (!this.store.isFrozen()) {
			this.store.freeze();
			for (const { socket } of this.sockets()) socket.close(closeCodes.deleted, 'Dashboard moved');
		}
		const updates = this.store.page(after);
		const { last } = this.store.bounds();
		return {
			updates,
			last,
			epoch: this.store.epoch(),
			snapshot: (updates.at(-1)?.seq ?? 0) >= last ? this.store.staged() : undefined,
		};
	}

	async backfill(teamId: string, id: string, epoch: number, apply: boolean) {
		const store = this.store.forDashboard(id);
		if (apply) await this.copy(teamId, store, epoch);
		return store.epoch() !== undefined;
	}

	private async copy(teamId: string, store: DashboardStore, epoch: number) {
		if (store.epoch() !== undefined) return;
		const source = this.env.DASHBOARD_SYNC.getByName(dashboardObjectName(teamId, store.dashboardId));
		while (store.epoch() === undefined) {
			const page = await source.freezePage(store.bounds().last);
			if ((this.store.epoch() ?? epoch) > epoch) return;
			if (page.last > 0 && !page.updates.length) throw new Error('Incomplete dashboard copy.');
			store.copyPage({ ...page, epoch: page.epoch ?? epoch });
		}
	}

	private async refresh(socket: WebSocket, attachment: Attachment, { ticket: token }: Message<'refresh'>) {
		const ticket: Ticket | undefined =
			(await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'team', token)) ??
			(await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'ticket', token));
		const current = attachment.ticket;
		if (
			ticket?.teamId !== current.teamId ||
			ticket.dashboardId !== current.dashboardId ||
			ticket.membershipId !== current.membershipId
		) {
			socket.close(closeCodes.invalid, 'Invalid ticket');
		} else if (this.admit(socket, ticket, this.store)) {
			if (ticket.epoch === current.epoch) {
				socket.serializeAttachment({ ...attachment, ticket } satisfies Attachment);
			} else {
				// The device needs the new epoch's codec
				socket.close(closeCodes.epoch, 'Epoch changed');
			}
		}
	}

	private hello(socket: WebSocket, attachment: Attachment, store: DashboardStore, after: number) {
		const dashboardId = store.dashboardId || undefined;
		const { first, last } = store.bounds();
		const page = after < last ? store.page(after) : [];
		let bytes = 0;
		for (const { seq, data } of page) {
			bytes += data.byteLength;
			this.send(socket, { dashboardId, type: 'update', seq, data });
		}
		const through = page.at(-1)?.seq ?? after;
		if (through < last) {
			this.send(socket, { dashboardId, type: 'page', seq: through });
			return bytes;
		}
		// In the same turn as the last page, so no update is added between catching up and getting new ones
		if (!attachment.ready) {
			attachment.ready = true;
			socket.serializeAttachment({ ...socket.deserializeAttachment(), ready: true });
		}
		this.send(socket, { dashboardId, type: 'ready', seq: last, compact: last - first >= compactAfter });
		return bytes;
	}

	private push(
		socket: WebSocket,
		attachment: Attachment,
		store: DashboardStore,
		{ id, data, replacesThrough }: Message<'push'>,
	) {
		if (store.stagedAt() !== undefined) {
			this.send(socket, { type: 'error', id, code: 'rotating' });
			return;
		}
		if (
			!attachment.ready ||
			data.length === 0 ||
			data.length > maxUpdateLength ||
			(attachment.ticket.encrypted && data.length < minEncryptedLength) ||
			(replacesThrough !== undefined && replacesThrough > store.bounds().last)
		) {
			this.send(socket, { type: 'error', id, code: 'invalid' });
			return;
		}
		const seq = store.append(data, replacesThrough);
		// Nothing is sent until the write is durable
		this.send(socket, { type: 'ack', id, seq, compact: this.compactDue(store) });
		for (const other of this.sockets()) {
			if (other.socket !== socket && other.attachment.ready) {
				this.send(other.socket, {
					type: 'update',
					seq,
					data,
					...(store.dashboardId ? { dashboardId: store.dashboardId, live: true } : {}),
				});
			}
		}
	}

	private async stage(
		socket: WebSocket,
		{ ticket }: Attachment,
		store: DashboardStore,
		{ id, data, baseSeq }: Message<'stage'>,
	) {
		if (!ticket.admin) {
			this.send(socket, { type: 'error', id, code: 'forbidden' });
		} else if (data.length === 0 || data.length > maxUpdateLength) {
			this.send(socket, { type: 'error', id, code: 'invalid' });
		} else if (baseSeq !== store.bounds().last) {
			this.send(socket, { type: 'error', id, code: 'stale' });
		} else {
			const epoch = store.epoch()! + 1;
			const stagedAt = Date.now();
			store.stage({ epoch, baseSeq, stagedAt, data });
			const { token } = await signToken(
				this.env.DASHBOARD_SYNC_SECRET,
				'receipt',
				{ teamId: ticket.teamId, dashboardId: ticket.dashboardId ?? store.dashboardId, epoch, baseSeq },
				stagedAt,
			);
			this.send(socket, { type: 'staged', id, receipt: token });
		}
	}

	/** Close connections whose tickets expired without a refresh, ex. a removed member's if Convex couldn't reach us */
	override async alarm(): Promise<void> {
		const now = Date.now();
		let next = Infinity;
		for (const { socket, attachment } of this.sockets()) {
			if (attachment.ticket.expires <= now) {
				socket.close(closeCodes.expired, 'Ticket expired');
			} else {
				next = Math.min(next, attachment.ticket.expires);
			}
		}
		if (next !== Infinity) {
			await this.ctx.storage.setAlarm(next);
		}
	}

	/** A member left or was removed: refuse their tickets and close their connections */
	revoke(membershipId: string): void {
		this.store.revoke(membershipId);
		for (const { socket, attachment } of this.sockets()) {
			if (attachment.ticket.membershipId === membershipId) {
				socket.close(closeCodes.revoked, 'Membership ended');
			}
		}
	}

	deleteTeam(before: number) {
		this.store.deleteBefore(before);
		for (const { socket, attachment } of this.sockets()) {
			if (attachment.ticket.epoch < before) socket.close(closeCodes.deleted, 'Team reset');
		}
	}
	/** Delete the dashboard if it's stored under an epoch before `before`, so a copy uploaded since then stays */
	async deleteDashboard(before: number): Promise<void> {
		const epoch = this.store.epoch();
		if (epoch !== undefined && epoch >= before) {
			return;
		}
		for (const { socket } of this.sockets()) {
			socket.close(closeCodes.deleted, 'Dashboard deleted');
		}
		await this.ctx.storage.deleteAlarm();
		await this.store.clear();
		this.store.setEpoch(before);
	}

	/**
	 * Admit an agent's command, which Convex vouched for at `issued` under the team's `epoch`, like a member's ticket.
	 * Returns why it can't change the dashboard, if it can't.
	 */
	private admitAgent(epoch: number, issued: number, store: DashboardStore): 'stale' | 'rotating' | undefined {
		const ticket: Ticket = {
			teamId: '',
			dashboardId: '',
			membershipId: '',
			epoch,
			encrypted: false,
			admin: false,
			issued,
			expires: issued + ticketTtl,
		};
		if (this.applyAdmission(ticket, store).refused !== undefined) {
			return 'stale';
		}
		// An admin is changing end-to-end encryption, so edits wait like members' uploads
		return store.stagedAt() !== undefined ? 'rotating' : undefined;
	}

	/** Every update, for an agent's command to read the dashboard, see `agent/dashboards.ts` */
	async agentRead(
		epoch: number,
		issued: number,
		teamId?: string,
		id?: string,
	): Promise<{ updates: Uint8Array[] } | { refused: 'stale' | 'rotating' }> {
		const store = id ? this.store.forDashboard(id) : this.store;
		if (teamId && id) await this.copy(teamId, store, epoch);
		const refused = this.admitAgent(epoch, issued, store);
		if (refused) {
			return { refused };
		}
		const updates: Uint8Array[] = [];
		for (let page = store.page(0); page.length > 0; page = store.page(page.at(-1)!.seq)) {
			updates.push(...page.map(({ data }) => data));
		}
		return { updates };
	}

	/** Add an agent's change, and send it to connected devices like a member's */
	async agentAppend(
		epoch: number,
		issued: number,
		data: Uint8Array,
		teamId?: string,
		id?: string,
	): Promise<{ refused?: 'stale' | 'rotating' | 'invalid' }> {
		const store = id ? this.store.forDashboard(id) : this.store;
		if (teamId && id) await this.copy(teamId, store, epoch);
		const refused = this.admitAgent(epoch, issued, store);
		if (refused) {
			return { refused };
		}
		if (data.length === 0 || data.length > maxUpdateLength) {
			return { refused: 'invalid' };
		}
		const seq = store.append(data);
		for (const { socket, attachment } of this.sockets()) {
			if (attachment.ready) {
				this.send(socket, { type: 'update', seq, data, ...(id ? { dashboardId: id, live: true } : {}) });
			}
		}
		return {};
	}

	/** Copy updates from Convex with their seqs, so devices resume where they were, see `adminApi.import` */
	importUpdates(epoch: number, updates: { seq: number; data: Uint8Array }[]): boolean {
		return !this.store.isFrozen() && this.store.import(epoch, updates);
	}
}

/** Scoped by team, since dashboard IDs are only unique within one */
export function dashboardObjectName(teamId: string, dashboardId: string): string {
	return `${teamId}:${dashboardId}`;
}

export default defineDurableObject({
	name: 'dashboard-sync',
	class: DashboardSyncObject,
});
