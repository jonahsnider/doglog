import type { ConvexReactClient } from 'convex/react';
import type { TeamCodec } from '@/cloud/team-secret';
import { openNt, type NtClient } from '@/nt/client';
import { directRobot } from './direct';
import { negotiate, type Pair } from './peer';
import { relayError, relayProvider, type RelayStats } from './state';
import { viewer } from './viewer';
import { serveTelemetry } from './telemetry';
export type Connection = {
	pair: Pair;
	stop: () => void;
	negotiation?: ReturnType<typeof negotiate>;
	stats?: RelayStats;
};

export function startConnection(
	pair: Pair,
	client: ConvexReactClient,
	codec: TeamCodec,
	peer: string,
	changed: () => void,
	retry: (turn: boolean) => void,
	connected: () => void,
) {
	let closed = false;
	const watching = pair.viewer === peer;
	const user = watching ? viewer.get() : undefined;
	const direct = directRobot.get();
	let nt: NtClient | undefined;
	const c: Connection = {
		pair,
		stop() {
			closed = true;
			c.negotiation?.stop();
			nt?.close();
		},
	};

	function failed(turn: boolean) {
		if (!closed) {
			retry(turn);
		}
	}
	function start() {
		if (closed) {
			nt?.close();
			return;
		}
		const name = watching ? pair.providerName : pair.viewerName;
		const report = (stats: Partial<RelayStats>) => {
			if (closed) {
				return;
			}
			if (watching) {
				relayProvider.set((old) => ({ name, ...old, ...stats }));
			} else {
				c.stats = { name, ...c.stats, ...stats };
				changed();
			}
		};
		c.negotiation = negotiate(c.pair, {
			client,
			codec,
			peer,
			failed,
			report,
			attach(channel, update) {
				if (user) {
					connected();
					relayError.set(undefined);
					return user.receiver.attach(channel, update);
				}
				if (!nt || direct !== directRobot.get()) {
					channel.close();
					return () => {};
				}
				return serveTelemetry(nt, channel, update);
			},
		});
	}
	async function prepare() {
		if (!watching && direct) {
			nt = await openNt(direct.host);
		}
		start();
	}
	void prepare().catch(() => failed(false));
	return c;
}
