/// <reference types="void/env" />
// One object per team dashboard. It keeps the dashboard's updates in order, as opaque bytes, and sends them to connected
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
import { DashboardStore } from '../dashboard-sync/store';
import { signToken, type Ticket, verifyToken } from '../dashboard-sync/tokens';

/** Leaves room under SQLite's 8 MB row limit */
export const maxUpdateLength = 7_900_000;
/** Ask for a snapshot once a dashboard keeps this many updates after its oldest */
const compactAfter = 50;
/** AES-GCM's IV and tag */
const minEncryptedLength = 12 + 16;

export interface Env {
	DASHBOARD_SYNC_SECRET: string;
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

	private compactDue(): boolean {
		const { first, last } = this.store.bounds();
		return last - first >= compactAfter;
	}

	/** Check a ticket, moving the dashboard to its epoch when it's accepted, see `admission.ts` */
	private applyAdmission(ticket: Ticket): Admission {
		const admission = admit(
			ticket,
			{
				epoch: this.store.epoch(),
				stagedAt: this.store.staged()?.stagedAt,
				revoked: this.store.isRevoked(ticket.membershipId),
			},
			Date.now(),
		);
		if (admission.refused !== undefined) {
			return admission;
		}
		switch (admission.change) {
			case 'initialize':
				this.store.setEpoch(ticket.epoch);
				break;
			case 'advance':
				this.store.advance(ticket.epoch);
				for (const other of this.sockets()) {
					if (other.attachment.ticket.epoch < ticket.epoch) {
						other.socket.close(closeCodes.epoch, 'Epoch changed');
					}
				}
				break;
			case 'drop-staged':
				this.store.dropStaged();
				break;
		}
		return admission;
	}

	/** Check a ticket, moving the dashboard to its epoch. Returns whether it's accepted, closing the socket if not. */
	private admit(socket: WebSocket, ticket: Ticket): boolean {
		const admission = this.applyAdmission(ticket);
		if (admission.refused !== undefined) {
			socket.close(admission.refused, 'Refused');
			return false;
		}
		return true;
	}

	override async fetch(request: Request): Promise<Response> {
		const token = new URL(request.url).searchParams.get('ticket') ?? '';
		const ticket = await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'ticket', token);
		if (!ticket) {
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
		if (!this.admit(socket, attachment.ticket)) {
			return;
		}
		switch (message.type) {
			case 'hello':
				this.hello(socket, attachment, message);
				return;
			case 'push':
				this.push(socket, attachment, message);
				return;
			case 'stage':
				await this.stage(socket, attachment, message);
				return;
		}
	}

	private async refresh(socket: WebSocket, attachment: Attachment, { ticket: token }: Message<'refresh'>) {
		const ticket = await verifyToken(this.env.DASHBOARD_SYNC_SECRET, 'ticket', token);
		const current = attachment.ticket;
		if (
			ticket?.teamId !== current.teamId ||
			ticket.dashboardId !== current.dashboardId ||
			ticket.membershipId !== current.membershipId
		) {
			socket.close(closeCodes.invalid, 'Invalid ticket');
		} else if (this.admit(socket, ticket)) {
			if (ticket.epoch === current.epoch) {
				socket.serializeAttachment({ ...attachment, ticket } satisfies Attachment);
			} else {
				// The device needs the new epoch's codec
				socket.close(closeCodes.epoch, 'Epoch changed');
			}
		}
	}

	private hello(socket: WebSocket, attachment: Attachment, { after }: Message<'hello'>) {
		const page = this.store.page(after);
		for (const { seq, data } of page) {
			this.send(socket, { type: 'update', seq, data });
		}
		const { last } = this.store.bounds();
		const through = page.at(-1)?.seq ?? after;
		if (through < last) {
			this.send(socket, { type: 'page', seq: through });
			return;
		}
		// In the same turn as the last page, so no update is added between catching up and getting new ones
		socket.serializeAttachment({ ...attachment, ready: true } satisfies Attachment);
		this.send(socket, { type: 'ready', seq: last, compact: this.compactDue() });
	}

	private push(socket: WebSocket, attachment: Attachment, { id, data, replacesThrough }: Message<'push'>) {
		if (this.store.staged()) {
			this.send(socket, { type: 'error', id, code: 'rotating' });
			return;
		}
		if (
			!attachment.ready ||
			data.length === 0 ||
			data.length > maxUpdateLength ||
			(attachment.ticket.encrypted && data.length < minEncryptedLength) ||
			(replacesThrough !== undefined && replacesThrough > this.store.bounds().last)
		) {
			this.send(socket, { type: 'error', id, code: 'invalid' });
			return;
		}
		const seq = this.store.append(data, replacesThrough);
		// Nothing is sent until the write is durable
		this.send(socket, { type: 'ack', id, seq, compact: this.compactDue() });
		for (const other of this.sockets()) {
			if (other.socket !== socket && other.attachment.ready) {
				this.send(other.socket, { type: 'update', seq, data });
			}
		}
	}

	private async stage(socket: WebSocket, { ticket }: Attachment, { id, data, baseSeq }: Message<'stage'>) {
		if (!ticket.admin) {
			this.send(socket, { type: 'error', id, code: 'forbidden' });
		} else if (data.length === 0 || data.length > maxUpdateLength) {
			this.send(socket, { type: 'error', id, code: 'invalid' });
		} else if (baseSeq !== this.store.bounds().last) {
			this.send(socket, { type: 'error', id, code: 'stale' });
		} else {
			const epoch = this.store.epoch()! + 1;
			const stagedAt = Date.now();
			this.store.stage({ epoch, baseSeq, stagedAt, data });
			const { token } = await signToken(
				this.env.DASHBOARD_SYNC_SECRET,
				'receipt',
				{ teamId: ticket.teamId, dashboardId: ticket.dashboardId, epoch, baseSeq },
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
	}

	/**
	 * Admit an agent's command, which Convex vouched for at `issued` under the team's `epoch`, like a member's ticket.
	 * Returns why it can't change the dashboard, if it can't.
	 */
	private admitAgent(epoch: number, issued: number): 'stale' | 'rotating' | undefined {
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
		if (this.applyAdmission(ticket).refused !== undefined) {
			return 'stale';
		}
		// An admin is changing end-to-end encryption, so edits wait like members' uploads
		return this.store.staged() ? 'rotating' : undefined;
	}

	/** Every update, for an agent's command to read the dashboard, see `agent/dashboards.ts` */
	agentRead(epoch: number, issued: number): { updates: Uint8Array[] } | { refused: 'stale' | 'rotating' } {
		const refused = this.admitAgent(epoch, issued);
		if (refused) {
			return { refused };
		}
		const updates: Uint8Array[] = [];
		for (let page = this.store.page(0); page.length > 0; page = this.store.page(page.at(-1)!.seq)) {
			updates.push(...page.map(({ data }) => data));
		}
		return { updates };
	}

	/** Add an agent's change, and send it to connected devices like a member's */
	agentAppend(epoch: number, issued: number, data: Uint8Array): { refused?: 'stale' | 'rotating' | 'invalid' } {
		const refused = this.admitAgent(epoch, issued);
		if (refused) {
			return { refused };
		}
		if (data.length === 0 || data.length > maxUpdateLength) {
			return { refused: 'invalid' };
		}
		const seq = this.store.append(data);
		for (const { socket, attachment } of this.sockets()) {
			if (attachment.ready) {
				this.send(socket, { type: 'update', seq, data });
			}
		}
		return {};
	}

	/** Copy updates from Convex with their seqs, so devices resume where they were, see `adminApi.import` */
	importUpdates(epoch: number, updates: { seq: number; data: Uint8Array }[]): boolean {
		return this.store.import(epoch, updates);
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
