import type { DatabaseSync } from 'node:sqlite';
import { ConvexClient } from 'convex/browser';
import { api } from '../../cloud/convex/_generated/api';
import type { Id } from '../../cloud/convex/_generated/dataModel';
import { plainCodec, secretCodec, type TeamCodec } from '@/cloud/codec';
import { openLocalNt } from '@/nt/local';
import { negotiate } from '@/relay/peer';
import { serveTelemetry } from '@/relay/telemetry-sender';
import type { CloudStatus } from '@/systemcore/api';
import { unseal } from '@/systemcore/provision';
import { uploadFinished } from './upload';
import type { Roots } from './logs';
function provide(
	client: ConvexClient,
	peer: string,
	token: string,
	linkId: Id<'robotLinks'>,
	codec: TeamCodec,
	port: number,
) {
	const active = new Map<string, ReturnType<typeof negotiate>>();
	const unsubscribe = client.onUpdate(api.relay.systemcoreConnections, { peer, linkId, token }, (pairs) => {
		for (const [id, c] of active) {
			if (!pairs.some((p) => p.id === id)) {
				c.stop();
				active.delete(id);
			}
		}
		for (const pair of pairs) {
			const existing = active.get(pair.id);
			if (existing) {
				existing.update(pair);
				continue;
			}
			const connection = negotiate(pair, {
				client,
				codec,
				peer,
				token,
				report: () => {},
				failed() {
					active.delete(pair.id);
					void client.mutation(api.relay.close, { peer, token, id: pair.id }).catch(() => {});
				},
				attach(channel, report) {
					const nt = openLocalNt('127.0.0.1', port);
					const stop = serveTelemetry(nt, channel, () => true, report);
					return () => {
						stop();
						nt.close();
					};
				},
			});
			active.set(pair.id, connection);
		}
	});
	return () => {
		unsubscribe();
		for (const c of active.values()) {
			c.stop();
		}
		active.clear();
	};
}

type Device = { privateKey: CryptoKey };
type Config = Awaited<ReturnType<typeof unseal>>;
export function connectCloud(
	robot: string,
	linkId: Id<'robotLinks'>,
	token: string,
	device: Device,
	port: number,
	roots: Roots,
	db: DatabaseSync,
	control: { relay: () => boolean; uploads: () => boolean },
) {
	const client = new ConvexClient(process.env['SYSTEMCORE_CONVEX_URL'] ?? import.meta.env.VITE_CONVEX_URL);
	const args = { linkId, token };
	const peer = `systemcore:${crypto.randomUUID()}`;
	let config: Config | undefined;
	let codec: TeamCodec | undefined;
	let team: string | undefined;
	let state: CloudStatus['state'] = 'offline';
	let failed = false;
	db.exec('CREATE TABLE IF NOT EXISTS lastUpload(link TEXT PRIMARY KEY, at INTEGER)');
	const saved = db.prepare('SELECT at FROM lastUpload WHERE link=?').get(linkId)?.['at'];
	let lastUpload = typeof saved === 'number' ? saved : undefined;
	function uploaded() {
		lastUpload = Date.now();
		db.prepare('INSERT OR REPLACE INTO lastUpload VALUES (?,?)').run(linkId, lastUpload);
	}
	function status(): CloudStatus {
		if (!client.connectionState().isWebSocketConnected) {
			return { state: 'offline', team };
		}
		if (!config || state === 'error') {
			return { state };
		}
		if (performance.now() >= lease) {
			return { state: 'offline', team };
		}
		return {
			state: 'connected',
			team,
			relay: codec ? (control.relay() ? (stopRelay ? 'available' : 'connecting') : 'paused') : 'off',
			uploads: config.storage
				? control.uploads()
					? upload
						? 'checking'
						: failed
							? 'retry'
							: 'current'
					: 'paused'
				: 'off',
			lastUpload,
		};
	}
	let generation = 0;
	let stopRelay: (() => void) | undefined;
	let upload: AbortController | undefined;
	let retry = 0;
	let lease = 0;
	let nextHeartbeat = 0;
	let pending = false;
	let advertised = false;
	let closed = false;
	function stop() {
		upload?.abort();
		stopRelay?.();
		stopRelay = undefined;
	}
	function tick() {
		if (closed) {
			return;
		}
		const now = performance.now();
		const online = client.connectionState().isWebSocketConnected;
		const relay = Boolean(codec && control.relay());
		if (!online || !config || !control.uploads() || now >= lease) {
			upload?.abort();
		}
		if (!online || !relay || now >= lease) {
			stopRelay?.();
			stopRelay = undefined;
		}
		if (!config || !online) {
			return;
		}
		if (!pending && (advertised !== relay || now >= nextHeartbeat)) {
			pending = true;
			const current = generation;
			nextHeartbeat = now + 10000;
			void client
				.mutation(api.relay.systemcoreHeartbeat, { ...args, peer, advertise: relay })
				.then(() => {
					if (generation === current) {
						lease = now + 30000;
						advertised = relay;
					}
					return undefined;
				})
				.catch(() => {
					lease = 0;
					stop();
				})
				.finally(() => {
					pending = false;
				});
		}
		if (now >= lease) {
			return;
		}
		if (advertised && codec && relay && !stopRelay) {
			stopRelay = provide(client, peer, token, linkId, codec, port);
		}
		if (config.storage && !upload && control.uploads() && now >= retry) {
			const controller = new AbortController();
			upload = controller;
			process.env['TZ'] = config.zone;
			void uploadFinished(roots, config.storage, db, linkId, controller.signal, uploaded)
				.then(() => {
					failed = false;
					retry = performance.now() + 30000;
					return undefined;
				})
				.catch(() => {
					if (!controller.signal.aborted) {
						failed = true;
						retry = performance.now() + 60000;
						process.emitWarning('Systemcore log upload failed. Retrying in one minute.');
					}
				})
				.finally(() => {
					upload = undefined;
				});
		}
	}
	const watch = client.onUpdate(
		api.relay.systemcoreAccess,
		args,
		async (grant) => {
			const current = ++generation;
			// The Relay envelope is immutable for this installation and team epoch.
			// Updating storage must not disconnect viewers.
			upload?.abort();
			retry = 0;
			failed = false;
			if (
				grant &&
				grant.robotId === robot &&
				config?.epoch === grant.epoch &&
				config.teamId === grant.teamId &&
				Boolean(codec) === grant.enabled
			) {
				team = grant.teamName;
				config = { ...config, storage: undefined };
			} else {
				stop();
				config = undefined;
				codec = undefined;
				lease = 0;
				nextHeartbeat = 0;
				team = undefined;
				state = 'setup';
			}
			if (!grant || grant.robotId !== robot) {
				return;
			}
			try {
				const relaySettings = await unseal(device.privateKey, grant.relay);
				if (
					relaySettings.linkId !== linkId ||
					relaySettings.teamId !== grant.teamId ||
					relaySettings.epoch !== grant.epoch
				) {
					return;
				}
				if (grant.encrypted !== Boolean(relaySettings.signalKey)) {
					return;
				}
				const signal = grant.enabled
					? relaySettings.signalKey === undefined
						? plainCodec(grant.epoch)
						: await secretCodec(grant.teamId, relaySettings.signalKey, grant.epoch)
					: undefined;
				if (current !== generation) {
					return;
				}
				state = 'connected';
				team = grant.teamName;
				config = { ...relaySettings, storage: undefined };
				codec = signal;
				tick();
				if (grant.uploads) {
					const settings = await unseal(device.privateKey, grant.uploads);
					if (
						current !== generation ||
						settings.linkId !== linkId ||
						settings.teamId !== grant.teamId ||
						settings.epoch !== grant.epoch
					) {
						return;
					}
					config = settings;
					tick();
				}
			} catch {
				if (current === generation) {
					state = 'error';
				}
				process.emitWarning('Could not load Systemcore settings.');
			}
		},
		() => {
			generation++;
			state = 'error';
			config = undefined;
			codec = undefined;
			stop();
		},
	);
	const timer = setInterval(tick, 500);
	return {
		status,
		tick,
		close() {
			closed = true;
			generation++;
			clearInterval(timer);
			stop();
			watch();
			void client.close();
		},
	};
}
