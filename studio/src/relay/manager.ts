import type { ConvexReactClient } from 'convex/react';
import { api } from '../../../cloud/convex/_generated/api';
import type { CloudSession } from '@/cloud/session';
import type { TeamCodec } from '@/cloud/team-secret';
import { startConnection, type Connection } from './connection';
import { authorizationGrace, chooseProvider } from './lease';
import { directRobot } from './direct';
import type { Pair } from './peer';
import {
	relayEligible,
	relayError,
	relayPausedUntil,
	relayProvider,
	relayRobots,
	relaySupported,
	relayVersion,
	relayViewers,
	type RelayRobot,
} from './state';
import { authorizedGroup, viewer } from './viewer';
export { openRemote } from './viewer';

/** Each signed-in window can provide a robot or own its device's shared viewing connection. */
export function startRelay(client: ConvexReactClient, { membershipId }: CloudSession, codec: TeamCodec) {
	if (!relaySupported) {
		return undefined;
	}
	const peer = crypto.randomUUID();
	const args = { peer, membershipId };
	let stopped = false;
	let online = client.connectionState().isWebSocketConnected;
	let registered = false;
	let advertised: RelayRobot['id'] | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let pauseTimer: ReturnType<typeof setTimeout> | undefined;
	const grace = authorizationGrace(() => {
		for (const c of active.values()) {
			remove(c, true);
		}
		registered = false;
		relayRobots.set(undefined);
		refresh();
		readDirectory();
	});
	let retry: ReturnType<typeof setTimeout> | undefined;
	let delay = 1000;
	const failed = new Set<string>();
	let requesting = false;
	const active = new Map<string, Connection>();
	const directory = client.watchQuery(api.relay.directory, { membershipId, systemcore: true });
	const connections = client.watchQuery(api.relay.connections, args);
	const viewers = () => relayViewers.set([...active.values()].flatMap((c) => (c.stats ? [c.stats] : [])));
	function remove(c: Connection, close: boolean) {
		if (!active.delete(c.pair.id)) {
			return;
		}
		c.stop();
		if (close) {
			void client.mutation(api.relay.close, { peer, id: c.pair.id }).catch(() => {});
		}
		if (c.pair.viewer === peer) {
			relayProvider.set(undefined);
		} else {
			viewers();
		}
	}
	function retryLater(provider: string) {
		failed.add(provider);
		clearTimeout(retry);
		retry = setTimeout(() => {
			retry = undefined;
			void request();
		}, delay);
		delay = Math.min(30000, delay * 2);
	}
	async function request() {
		const target = viewer.get();
		if (stopped || !online || !registered || !target || requesting || retry !== undefined) {
			return;
		}
		if ([...active.values()].some((c) => c.pair.viewer === peer)) {
			return;
		}
		const robot = relayRobots.get()?.find((r) => r.id === target.linkId);
		if (robot?.enabled !== true) {
			return;
		}
		const provider = chooseProvider(robot.providers, failed);
		if (!provider) {
			relayError.set(robot.providers.length > 0 ? 'Update Studio to connect remotely' : undefined);
			return;
		}
		requesting = true;
		try {
			const id = await client.mutation(api.relay.request, {
				peer,
				linkId: target.linkId,
				provider: provider.id,
				session: target.session,
			});
			if (stopped || target !== viewer.get()) {
				await client.mutation(api.relay.close, { peer, id });
			}
		} catch {
			if (!stopped) {
				retryLater(provider.id);
			}
		} finally {
			requesting = false;
		}
	}
	function begin(pair: Pair) {
		const c = startConnection(
			pair,
			client,
			codec,
			peer,
			viewers,
			(turn) => {
				remove(c, true);
				if (pair.viewer === peer) {
					if (turn) {
						relayError.set('Couldn’t establish a remote connection');
					}
					retryLater(pair.provider);
				}
			},
			() => {
				delay = 1000;
				failed.clear();
			},
		);
		active.set(pair.id, c);
	}
	function readPairs() {
		if (stopped || !online || !registered) {
			return;
		}
		let rows: Pair[];
		try {
			rows = connections.localQueryResult() ?? [];
		} catch {
			rows = [];
		}
		for (const c of active.values()) {
			if (!rows.some((row) => row.id === c.pair.id)) {
				remove(c, false);
				if (c.pair.viewer === peer) {
					retryLater(c.pair.provider);
				}
			}
		}
		for (const pair of rows) {
			if (pair.provider === peer ? pair.linkId !== advertised : pair.linkId !== viewer.get()?.linkId) {
				continue;
			}
			const existing = active.get(pair.id);
			if (existing) {
				existing.pair = pair;
				existing.negotiation?.update(pair);
			} else {
				begin(pair);
			}
		}
	}
	function heartbeat() {
		clearTimeout(timer);
		if (!online || stopped) {
			return;
		}
		if (!advertised && !viewer.get()) {
			if (registered) {
				void client.mutation(api.relay.leave, { peer }).catch(() => {});
			}
			registered = false;
			return;
		}
		const confirm = grace.heartbeat();
		void client
			.mutation(api.relay.heartbeat, { ...args, version: relayVersion, epoch: codec.epoch, linkId: advertised })
			.then(() => {
				if (stopped || !confirm()) {
					return undefined;
				}
				if (!registered) {
					registered = true;
					readDirectory();
					readPairs();
				}
				return request();
			})
			.catch(() => {
				registered = false;
				grace.lost();
			});
		timer = setTimeout(heartbeat, 10000);
	}
	function refresh() {
		const robot = relayRobots.get()?.find((r) => r.robotId === directRobot.get()?.robotId && r.enabled);
		relayEligible.set(Boolean(robot));
		const until = relayPausedUntil.get();
		clearTimeout(pauseTimer);
		if (until > 0) {
			if (until <= Date.now()) {
				relayPausedUntil.set(0);
				return;
			}
			pauseTimer = setTimeout(() => relayPausedUntil.set(0), until - Date.now());
		}
		const next = until === 0 ? robot?.id : undefined;
		for (const c of active.values()) {
			if (c.pair.linkId !== (c.pair.provider === peer ? next : viewer.get()?.linkId)) {
				remove(c, true);
			}
		}
		if (advertised !== next) {
			advertised = next;
			heartbeat();
		}
	}
	function readDirectory() {
		if (!online || stopped) {
			return;
		}
		let robots: RelayRobot[] | undefined;
		try {
			robots = directory.localQueryResult();
		} catch {
			robots = [];
		}
		if (!robots) {
			return;
		}
		const link = viewer.get()?.linkId;
		const before = relayRobots.get()?.find((r) => r.id === link)?.providers;
		relayRobots.set(robots);
		refresh();
		if (
			robots.find((r) => r.id === link)?.providers.some((p) => before?.some((old) => old.id === p.id) !== true) === true
		) {
			clearTimeout(retry);
			retry = undefined;
		}
		void request();
	}
	const watches = [
		directRobot.subscribe(refresh),
		relayPausedUntil.subscribe(refresh),
		viewer.subscribe(() => {
			clearTimeout(retry);
			retry = undefined;
			failed.clear();
			delay = 1000;
			refresh();
			heartbeat();
		}),
	];
	const disconnect = client.subscribeToConnectionState((state) => {
		if (online === state.isWebSocketConnected) {
			return;
		}
		online = state.isWebSocketConnected;
		if (online) {
			heartbeat();
			if (!viewer.get() && !advertised) {
				readDirectory();
			}
		} else {
			registered = false;
			grace.lost();
		}
	});
	const unwatch = directory.onUpdate(readDirectory);
	const unwatchPairs = connections.onUpdate(readPairs);
	authorizedGroup.set(`${membershipId}:${codec.epoch}`);
	readDirectory();
	return () => {
		stopped = true;
		unwatch();
		unwatchPairs();
		disconnect();
		for (const watch of watches) {
			watch.unsubscribe();
		}
		clearTimeout(timer);
		grace.clear();
		clearTimeout(retry);
		clearTimeout(pauseTimer);
		authorizedGroup.set(undefined);
		relayRobots.set(undefined);
		relayEligible.set(false);
		for (const c of active.values()) {
			remove(c, false);
		}
		void client.mutation(api.relay.leave, { peer }).catch(() => {});
	};
}
