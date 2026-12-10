// oxlint-disable max-lines -- Each dashboard's connection, downloads, and uploads share the same state per dashboard
// Syncs a team's Cloud dashboards. Each one's updates are kept in order by its own object in Cloud's dashboard sync
// Worker, encrypted with the team secret when the team uses end-to-end encryption, and a snapshot periodically replaces
// the updates before it, see `cloud/worker/durable-objects/dashboard-sync.ts`. Convex lists the team's dashboards and vouches
// for each connection, see `cloud/convex/cloudDashboards.ts`. The team's order and folders sync the same way, as a
// dashboard with the ID `treeSyncId()`.
import type { ConvexReactClient } from 'convex/react';
import { LoroDoc } from 'loro-crdt';
import { getDoc, getSharing, idsStore, subscribeDashboards } from '@/dashboards/dashboards';
import { readSharing } from '@doglog/dashboards/dashboards/doc';
import { saveDashboardDoc } from '@/dashboards/saved-doc';
import { getTreeDoc, resetTree, saveTree, treeSyncId } from '@/dashboards/folders';
import { api } from '../../../cloud/convex/_generated/api.js';
import { closeCodes, type DashboardSocket, joinEncoded, openDashboardSocket, splitEncoded } from './dashboard-socket';
import { type CloudSession, cloudScope } from './session';
import {
	decodeVersion,
	discard,
	encodeVersion,
	getSyncState,
	hasUnpushed,
	includeVersion,
	savePulled,
	setSyncState,
} from './sync-state';
import type { TeamCodec } from './team-secret';

/** Changes are batched, so dragging a split or typing a name doesn't upload every step */
const pushDelay = 250;
const retryDelay = 5000;

interface Connection {
	socket?: DashboardSocket;
	/** Whether this device caught up, after which it gets each new update as it's added */
	ready: boolean;
	/** Whether Cloud asked this device to replace the dashboard's updates with a snapshot */
	compact: boolean;
	/** Updates imported since the document was last saved, saved together while catching up */
	unsaved: Uint8Array[];
	lastSeq?: number;
}

/**
 * Keep the team's Cloud dashboards in sync with Cloud until the returned function is called. Only one window per
 * device should sync, the others follow its changes through local storage.
 */
export function startCloudSync(client: ConvexReactClient, session: CloudSession, codec: TeamCodec): () => void {
	const { teamId } = session;
	const { epoch } = codec;
	const scope = cloudScope(teamId);
	let stopped = false;
	const queues = new Map<string, Promise<void>>();
	const connections = new Map<string, Connection>();
	const retries = new Map<string, ReturnType<typeof setTimeout>>();
	/** Dashboards being downloaded for the first time, saved once caught up so they don't show half loaded */
	const incoming = new Map<string, { doc: LoroDoc; pulledSeq: number }>();
	/** Dashboards that turned out not to be this team's */
	const ignored = new Set<string>();
	/** Dashboards with updates this device couldn't read, which a snapshot from here would drop */
	const incomplete = new Set<string>();
	const compacting = new Set<string>();
	let listed = new Set<string>();
	let pushTimer: ReturnType<typeof setTimeout> | undefined;
	/** The team's order and folders sync like a dashboard, under this ID */
	const treeId = treeSyncId(teamId);

	/** Uploads for one dashboard run one at a time */
	function enqueue(id: string, task: () => Promise<void>): Promise<void> {
		const next = (queues.get(id) ?? Promise.resolve()).then(() => (stopped ? undefined : task()));
		const settled = next.catch(() => {
			// Uploads are retried, see `pushAll()`
		});
		queues.set(id, settled);
		return next;
	}

	/** Whether a local dashboard is one of this team's, so a dashboard with the same ID is never merged into it */
	function isLocal(id: string): boolean {
		return id === treeId || (idsStore.get().includes(id) && getSharing(id).scope === scope);
	}

	function getLocalDoc(id: string): LoroDoc {
		return id === treeId ? getTreeDoc(scope) : getDoc(id).doc;
	}

	/** This device's dashboards with the team, and its order and folders */
	function localIds(): string[] {
		return [treeId, ...idsStore.get()].filter((id) => isLocal(id));
	}

	function open(id: string): void {
		if (stopped || connections.has(id) || ignored.has(id) || (idsStore.get().includes(id) && !isLocal(id))) {
			return;
		}
		clearTimeout(retries.get(id));
		retries.delete(id);
		if (!isLocal(id) && !incoming.has(id)) {
			incoming.set(id, { doc: new LoroDoc(), pulledSeq: 0 });
		}
		const connection: Connection = { ready: false, compact: false, unsaved: [] };
		connections.set(id, connection);
		void connect(id, connection);
	}

	async function connect(id: string, connection: Connection): Promise<void> {
		let socket: DashboardSocket;
		try {
			socket = await openDashboardSocket(client, session.membershipId, epoch, id, {
				after: () => incoming.get(id)?.pulledSeq ?? getSyncState(id)?.pulledSeq ?? 0,
				update: (seq, data) => receive(id, connection, seq, data),
				ready: (_seq, compact) => {
					connection.ready = true;
					connection.compact = compact;
					const pending = incoming.get(id);
					if (pending) {
						maybeFinishIncoming(id, pending);
					} else {
						save(id, connection);
					}
					maybeCompact(id);
					schedulePush(0);
				},
				close: (code) => closed(id, connection, code),
			});
		} catch {
			closed(id, connection, 0);
			return;
		}
		if (connections.get(id) === connection) {
			connection.socket = socket;
		} else {
			socket.close();
		}
	}

	function closed(id: string, connection: Connection, code: number): void {
		if (connections.get(id) !== connection) {
			return;
		}
		save(id, connection);
		connections.delete(id);
		// A membership or epoch that ended restarts syncing with the new one, and a deleted dashboard is uploaded again
		// by `handleList()` if this device has a copy
		const final: number[] = [closeCodes.revoked, closeCodes.epoch, closeCodes.deleted];
		if (stopped || final.includes(code)) {
			return;
		}
		retries.set(
			id,
			setTimeout(() => {
				retries.delete(id);
				if (listed.has(id) || isLocal(id)) {
					open(id);
				}
			}, retryDelay),
		);
	}

	async function receive(id: string, connection: Connection, seq: number, data: Uint8Array) {
		const pending = incoming.get(id);
		if (!pending && !isLocal(id)) {
			return;
		}
		const bytes = await codec.decode(`dashboard:${id}`, splitEncoded(codec, data)).catch(() => undefined);
		if (bytes === undefined) {
			incomplete.add(id);
		} else {
			try {
				(pending?.doc ?? getLocalDoc(id)).import(bytes);
				connection.unsaved.push(bytes);
			} catch {
				incomplete.add(id);
			}
		}
		if (pending) {
			pending.pulledSeq = seq;
			if (connection.ready) {
				maybeFinishIncoming(id, pending);
			}
			return;
		}
		connection.lastSeq = seq;
		if (connection.ready) {
			save(id, connection);
		}
	}

	/** Save a local dashboard and how far it synced */
	function save(id: string, connection: Connection): void {
		if (connection.lastSeq !== undefined && isLocal(id)) {
			if (id === treeId) {
				saveTree(scope);
			} else {
				saveDashboardDoc(id, getDoc(id).doc);
			}
			savePulled(id, getLocalDoc(id), connection.lastSeq, connection.unsaved, epoch, session.membershipId);
			connection.lastSeq = undefined;
			connection.unsaved = [];
		}
	}

	/** Show a dashboard once it's caught up, or once it has any update, since it's listed before its first upload */
	function maybeFinishIncoming(id: string, { doc, pulledSeq }: { doc: LoroDoc; pulledSeq: number }): void {
		if (pulledSeq === 0) {
			return;
		}
		incoming.delete(id);
		// A dashboard that isn't this team's can't be shown with the team's dashboards
		if (readSharing(doc).scope !== scope || idsStore.get().includes(id)) {
			ignored.add(id);
			connections.get(id)?.socket?.close();
			connections.delete(id);
			return;
		}
		// Saved first so loading it doesn't start it with an empty layout
		saveDashboardDoc(id, doc);
		setSyncState(id, {
			pulledSeq: doc.exportPendingUpdates() === undefined ? pulledSeq : 0,
			epoch,
			membershipId: session.membershipId,
			pushed: encodeVersion(doc.oplogVersion()),
		});
		getDoc(id);
		idsStore.set((ids) => (ids.includes(id) ? ids : [...ids, id]));
	}

	/** Upload local changes, or with `replace`, a snapshot replacing every update this device saved */
	async function push(id: string, replace = false): Promise<void> {
		const connection = connections.get(id);
		const socket = connection?.socket;
		if (!isLocal(id) || incoming.has(id) || connection?.ready !== true || !socket) {
			return;
		}
		const state = getSyncState(id);
		const doc = getLocalDoc(id);
		const version = doc.oplogVersion();
		// Nobody has organized the team's dashboards yet
		if (id === treeId && version.toJSON().size === 0) {
			return;
		}
		const from = !replace && state?.pushed !== undefined ? decodeVersion(state.pushed) : undefined;
		if (from && (version.compare(from) ?? 1) <= 0) {
			return;
		}
		const bytes = from ? doc.export({ mode: 'update', from }) : doc.export({ mode: 'snapshot' });
		// A snapshot includes every update this device saved, so it can replace them
		const replacesThrough = from === undefined && !incomplete.has(id) ? (state?.pulledSeq ?? 0) : undefined;
		const reply = await socket.request({
			type: 'push',
			data: joinEncoded(await codec.encode(`dashboard:${id}`, bytes)),
			...(replacesThrough === undefined ? {} : { replacesThrough }),
		});
		if (reply.type !== 'ack') {
			// An admin is changing end-to-end encryption, a new ticket lets the dashboard learn if they stopped
			if (reply.type === 'error' && reply.code === 'rotating') {
				socket.refresh();
			}
			throw new Error('Cloud refused the update.');
		}
		const current = getSyncState(id);
		const pulledSeq = current?.pulledSeq ?? 0;
		setSyncState(id, {
			membershipId: session.membershipId,
			epoch,
			// Keeps updates imported while this one uploaded
			pushed: includeVersion(current?.pushed, version),
			// Others' updates arrive before the reply, so only this upload is between them
			pulledSeq: reply.seq === pulledSeq + 1 ? reply.seq : pulledSeq,
		});
		connection.compact = reply.compact;
		maybeCompact(id);
	}

	function pushAll(): void {
		pushTimer = undefined;
		for (const id of localIds()) {
			open(id);
			void enqueue(id, () => push(id)).catch(() => schedulePush(retryDelay));
		}
	}

	function schedulePush(delay = pushDelay): void {
		if (!stopped) {
			pushTimer ??= setTimeout(pushAll, delay);
		}
	}

	/** Replace a dashboard's updates with a snapshot when Cloud asked for one, once this device has all of them */
	function maybeCompact(id: string): void {
		const connection = connections.get(id);
		if (
			!isLocal(id) ||
			connection?.ready !== true ||
			!connection.compact ||
			incomplete.has(id) ||
			compacting.has(id) ||
			// Until then, it can't replace every update it received
			getLocalDoc(id).exportPendingUpdates() !== undefined
		) {
			return;
		}
		compacting.add(id);
		void enqueue(id, () => push(id, true))
			.catch(() => undefined)
			.finally(() => {
				compacting.delete(id);
			});
	}

	function handleList(ids: string[]): void {
		listed = new Set(ids);
		// Replacing a team secret nobody had deleted the team's Cloud dashboards, so copies from before it upload again,
		// see the team-secret spec's nobody has the team secret
		for (const id of localIds()) {
			const state = getSyncState(id);
			if (state && state.epoch !== epoch && state.pulledSeq > 0 && !listed.has(id)) {
				setSyncState(id, { ...state, epoch, pulledSeq: 0, pushed: undefined });
				schedulePush(0);
			}
		}
		for (const id of ids) {
			open(id);
		}
	}

	// Edits made under a membership that ended aren't uploaded, see the shared-dashboards spec
	for (const id of localIds()) {
		const state = getSyncState(id);
		if (state && state.membershipId !== session.membershipId) {
			if (!hasUnpushed(getLocalDoc(id).oplogVersion(), state.pushed)) {
				setSyncState(id, { ...state, membershipId: session.membershipId });
			} else if (id === treeId) {
				resetTree(scope);
				setSyncState(id, undefined);
			} else {
				discard(id);
			}
		}
	}

	const listWatch = client.watchQuery(api.cloudDashboards.list, {});
	const handleListUpdate = () => {
		try {
			const dashboards = listWatch.localQueryResult();
			if (dashboards) {
				handleList(dashboards.map(({ dashboardId }) => dashboardId));
			}
		} catch {
			// Retried on the next update
		}
	};
	const unsubscribeList = listWatch.onUpdate(handleListUpdate);
	handleListUpdate();
	const unsubscribeDashboards = subscribeDashboards(() => schedulePush());
	let wasConnected = client.connectionState().isWebSocketConnected;
	const unsubscribeConnection = client.subscribeToConnectionState(({ isWebSocketConnected }) => {
		if (isWebSocketConnected && !wasConnected) {
			// Back online, so dashboards waiting to reconnect don't wait for their retry
			for (const id of retries.keys()) {
				open(id);
			}
			schedulePush(0);
			handleList([...listed]);
		}
		wasConnected = isWebSocketConnected;
	});
	schedulePush(0);

	return () => {
		stopped = true;
		clearTimeout(pushTimer);
		unsubscribeList();
		unsubscribeDashboards();
		unsubscribeConnection();
		for (const retry of retries.values()) {
			clearTimeout(retry);
		}
		for (const { socket } of connections.values()) {
			socket?.close();
		}
	};
}
