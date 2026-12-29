import { remoteId } from '@/relay/state';
import { waitForRobotConnection } from '@/data/robot-connection';
import { sessionName } from '@/simulator/session';
import type { LiveSource, Source } from '@/data/source';
import { robotCodePort, systemcorePort } from '@/nt/client';
import { isSimulator, isRemoteSimulator } from '@/simulator/target';
import { simulatorTarget } from '@/simulator/settings';
import { robotTargetStore } from '@/settings';
import { getRobotHost, simulatorHost } from '@/robot-target';

const probeTimeout = 1000;
// Allow time for DNS and the TLS handshake through a forwarding service.
const remoteProbeTimeout = 5000;

/** `blocked` when the browser won't let Studio connect, even if the server is up */
type Reachability = 'reachable' | 'unreachable' | 'blocked';

// Sharing and the source menus can all be waiting for the same robot when the user clicks Connect.
const robotProbes = new Map<string, Promise<Reachability>>();

function probe(host: string, port: number): Promise<Reachability> {
	if (STUDIO_NATIVE || STUDIO_SYSTEMCORE || isSimulator(host)) {
		return probeSocket(host, port);
	}
	const key = `${host}:${port}`;
	const existing = robotProbes.get(key);
	if (existing) {
		return existing;
	}
	const pending = waitForRobotConnection()
		.then<Reachability>(() =>
			// The user may have changed teams while the toast was open.
			host === getRobotHost(robotTargetStore.get()) ? probeSocket(host, port) : 'unreachable',
		)
		.finally(() => {
			robotProbes.delete(key);
		});
	robotProbes.set(key, pending);
	return pending;
}

async function probeSocket(host: string, port: number): Promise<Reachability> {
	const remote = isRemoteSimulator(host);
	let socket: WebSocket;
	try {
		const base = remote ? host : `ws://${host}:${port}`;
		socket = new WebSocket(`${base}/nt/doglog-studio`, [
			'v4.1.networktables.first.wpi.edu',
			'networktables.first.wpi.edu',
		]);
	} catch {
		// Browsers block insecure connections to some addresses from HTTPS pages. Chrome 147+ allows them with its local
		// network permission, only to IP literals and localhost. Safari always blocks them. The desktop app isn't limited.
		return 'blocked';
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	const reachable = await new Promise<boolean>((resolve) => {
		timer = setTimeout(() => resolve(false), remote ? remoteProbeTimeout : probeTimeout);
		socket.addEventListener('open', () => resolve(true));
		// Also fires when the connection fails
		socket.addEventListener('close', () => resolve(false));
	});
	clearTimeout(timer);
	socket.close();
	return reachable ? 'reachable' : 'unreachable';
}

/** Whether an NT4 server at `host` accepts a WebSocket connection. The connection is closed right away. */
export async function isReachable(host: string, port = robotCodePort): Promise<boolean> {
	return (await probe(host, port)) === 'reachable';
}

/**
 * Whether Studio can connect to `host`: its robot code's NT4 server, or for a robot, Systemcore's own server too, which
 * is up while robot code isn't running. Hosts the user denied local network access to aren't tried.
 */
async function reachability(host: string): Promise<Reachability> {
	if (isRemoteSimulator(host)) {
		return probe(host, robotCodePort);
	}
	const permission = host === simulatorHost ? 'loopback-network' : 'local-network';
	if ((await networkPermission(permission)) === 'denied') {
		return 'blocked';
	}
	if (!STUDIO_SYSTEMCORE && host === simulatorHost) {
		return probe(host, robotCodePort);
	}
	const results = await Promise.all([probe(host, robotCodePort), probe(host, systemcorePort)]);
	// Both ports are on the same host, so the browser blocks both or neither
	return results.includes('reachable') ? 'reachable' : results[0];
}

/** Whether Studio can connect to `host`, see `reachability()` */
export async function canConnect(host: string): Promise<boolean> {
	return (await reachability(host)) === 'reachable';
}

const retryDelay = 1000;

/**
 * Call `onReachable` with the first of `hosts` with a reachable NT4 server, in order of preference, checking again until
 * one is. Once the browser blocks every host, ex. the user denied the permission prompt, calls `onBlocked` instead.
 * Returns a function that stops checking.
 */
export function findReachable(
	hosts: readonly string[],
	onReachable: (host: string) => void,
	onBlocked: () => void,
): () => void {
	let stopped = false;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	const attempt = async () => {
		const reachable = await Promise.all(hosts.map((host) => reachability(host)));
		if (stopped) {
			return;
		}
		const host = hosts.find((_, index) => reachable[index] === 'reachable');
		if (host !== undefined) {
			onReachable(host);
		} else if (reachable.every((result) => result === 'blocked')) {
			onBlocked();
		} else {
			retryTimer = setTimeout(() => void attempt(), retryDelay);
		}
	};
	void attempt();
	return () => {
		stopped = true;
		clearTimeout(retryTimer);
	};
}

type NetworkPermission = 'local-network' | 'loopback-network';

/** The state of Chrome's Local Network Access permission for an address space, `granted` where it isn't needed */
async function networkPermission(permission: NetworkPermission): Promise<PermissionState> {
	// Pages served from this computer, ex. the dev server, are never asked, so the permission stays at "prompt"
	if (STUDIO_NATIVE || /^(localhost|127\.[\d.]+|\[::1\])$|\.localhost$/u.test(location.hostname)) {
		return 'granted';
	}
	try {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript doesn't know the Local Network Access permissions yet
		return (await navigator.permissions.query({ name: permission as PermissionName })).state;
	} catch {
		// Browsers without Local Network Access don't prompt
		return 'granted';
	}
}

/** Whether connecting to an address space won't show Chrome's Local Network Access permission prompt */
export async function canConnectWithoutPrompt(permission: NetworkPermission): Promise<boolean> {
	return (await networkPermission(permission)) === 'granted';
}

export function showConnectInAddMenu(live: LiveSource | undefined): boolean {
	return (
		live === undefined ||
		remoteId(live.host) !== undefined ||
		(live.status === 'disconnected' && sessionName(live.host) !== undefined)
	);
}

/** What Connect would connect to right now */
export type ConnectTarget = 'robot' | 'simulator';

/**
 * Check what Connect would connect to, without starting a connection.
 * Hosts that would show a permission prompt aren't checked, so this returns `undefined` until the user grants it by connecting.
 */
export async function findConnectTarget(
	robotHost: string | undefined,
	simulator = simulatorTarget(),
): Promise<ConnectTarget | undefined> {
	if (STUDIO_SYSTEMCORE) {
		return 'robot';
	}
	const [robot, simulation] = await Promise.all([
		robotHost !== undefined &&
			canConnectWithoutPrompt('local-network').then((allowed) => allowed && canConnect(robotHost)),
		simulator !== undefined &&
			(isRemoteSimulator(simulator)
				? isReachable(simulator)
				: canConnectWithoutPrompt('loopback-network').then((allowed) => allowed && isReachable(simulator))),
	]);
	if (robot) {
		return 'robot';
	}
	return simulation ? 'simulator' : undefined;
}

/**
 * Whether Connect would only reconnect to the server `source` is connected to, reconnecting to, or disconnected from.
 * `target` is what Connect would connect to, `undefined` when nothing is reachable.
 */
export function isSourceTarget(
	source: Source | undefined,
	target: ConnectTarget | undefined,
	simulator = simulatorTarget(),
): boolean {
	if (source?.type !== 'live' || remoteId(source.host) !== undefined || source.status === 'connecting') {
		return false;
	}
	if (sessionName(source.host) !== undefined) {
		return target === undefined;
	}
	if (isSimulator(source.host)) {
		return target !== 'robot' && source.host === simulator;
	}
	return target !== 'simulator';
}
