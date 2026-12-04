// Shares presence on the team's Cloud dashboards the same way as through a robot, see `@/sharing/presence` and
// `cloud/convex/presence.ts`. Unlike dashboard sync, every window sends and receives its own.
import type { ConvexReactClient } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { getSharing } from '@/dashboards/dashboards';
import { sessionId, userIdStore } from '@/sharing/identity';
import {
	getLocalPresence,
	type Presence,
	presenceSchema,
	type Session,
	setSessions,
	watchLocalPresence,
} from '@/sharing/presence';
import { api } from '../../../cloud/convex/_generated/api.js';
import { type CloudSession, cloudScope } from './session';
import type { TeamCodec } from './team-secret';

/** Every change is a Cloud write, so they're sent less often than to a robot */
const sendInterval = 1000;
/** Well within `presenceTtl` in `cloud/convex/presence.ts`, even if a hidden window's timers only run once a minute */
const refreshInterval = 20_000;

type Row = NonNullable<FunctionReturnType<typeof api.presence.list>>[number];

/** Show this window to the team on the Cloud dashboard it shows, and show the team's other windows, until stopped */
export function startCloudPresence(client: ConvexReactClient, session: CloudSession, codec: TeamCodec): () => void {
	const scope = cloudScope(session.teamId);
	const encoder = new TextEncoder();
	const decoder = new TextDecoder();
	let stopped = false;
	/** What Cloud has for this window, reused while it doesn't change so a refresh doesn't look like a change to others */
	let sent: { dashboardId: string; presence: Presence; encoded: { iv?: ArrayBuffer; data: ArrayBuffer } } | undefined;
	/** When this user last used another of their sessions */
	let ownLatest = 0;
	let queue = Promise.resolve();

	async function send(refresh: boolean): Promise<void> {
		const local = getLocalPresence();
		if (!local || getSharing(local.dashboardId).scope !== scope) {
			if (sent) {
				sent = undefined;
				await client.mutation(api.presence.leave, { sessionId });
			}
			return;
		}
		const { dashboardId } = local;
		const previous = sent?.dashboardId === dashboardId ? sent : undefined;
		const presence = {
			...local.presence,
			// Activity only changes which of a user's sessions looks active, so it's only sent when it would change that
			lastActiveAt:
				previous && previous.presence.lastActiveAt >= ownLatest
					? previous.presence.lastActiveAt
					: local.presence.lastActiveAt,
		};
		const unchanged = previous !== undefined && JSON.stringify(previous.presence) === JSON.stringify(presence);
		if (unchanged && !refresh) {
			return;
		}
		const encoded = unchanged
			? previous.encoded
			: await codec.encode(`presence:${dashboardId}`, encoder.encode(JSON.stringify(presence)));
		const saved = await client.mutation(api.presence.update, {
			sessionId,
			dashboardId,
			epoch: codec.epoch,
			...encoded,
		});
		// Tried again on the next change or refresh, ex. once a newly shared dashboard is in Cloud
		sent = saved ? { dashboardId, presence, encoded } : undefined;
	}

	function enqueue(refresh: boolean): void {
		queue = queue
			.then(() => (stopped ? undefined : send(refresh)))
			.catch(() => {
				sent = undefined;
			});
	}

	async function decode(row: Row): Promise<Session | undefined> {
		try {
			const bytes = await codec.decode(`presence:${row.dashboardId}`, row);
			const presence = presenceSchema.parse(JSON.parse(decoder.decode(bytes)));
			return { ...presence, userId: row.userId, sessionId: row.sessionId, dashboardId: row.dashboardId };
		} catch {
			return undefined;
		}
	}

	let received = 0;
	async function receive(rows: Row[]): Promise<void> {
		const current = ++received;
		const decoded = await Promise.all(rows.map((row) => decode(row)));
		if (stopped || current !== received) {
			return;
		}
		const userId = userIdStore.get();
		const sessions = new Map<string, Session>();
		ownLatest = 0;
		for (const other of decoded) {
			if (other === undefined || other.sessionId === sessionId) {
				continue;
			}
			// This user's other sessions aren't shown, but decide whether this one's activity is sent
			if (other.userId === userId) {
				ownLatest = Math.max(ownLatest, other.lastActiveAt);
			} else {
				sessions.set(other.sessionId, other);
			}
		}
		setSessions('cloud', sessions);
		enqueue(false);
	}

	const watch = client.watchQuery(api.presence.list, {});
	const handleList = () => {
		let rows: Row[] | null | undefined;
		try {
			rows = watch.localQueryResult();
		} catch {
			return;
		}
		if (rows !== undefined) {
			void receive(rows ?? []);
		}
	};
	const unsubscribeList = watch.onUpdate(handleList);
	handleList();

	const stopWatching = watchLocalPresence(sendInterval, () => enqueue(false));
	const refreshTimer = setInterval(() => enqueue(true), refreshInterval);
	// A window that was offline long enough to expire shows again right away
	let wasConnected = client.connectionState().isWebSocketConnected;
	const unsubscribeConnection = client.subscribeToConnectionState(({ isWebSocketConnected }) => {
		if (isWebSocketConnected && !wasConnected) {
			enqueue(true);
		}
		wasConnected = isWebSocketConnected;
	});
	const leave = () => {
		if (sent) {
			sent = undefined;
			void client.mutation(api.presence.leave, { sessionId }).catch(() => {});
		}
	};
	// Others would otherwise see a closed window until it expires
	window.addEventListener('pagehide', leave);
	enqueue(false);

	return () => {
		stopped = true;
		unsubscribeList();
		stopWatching();
		clearInterval(refreshTimer);
		unsubscribeConnection();
		window.removeEventListener('pagehide', leave);
		// After a send that's still in flight
		void queue.then(leave);
		setSessions('cloud', new Map());
	};
}
