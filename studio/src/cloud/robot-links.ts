import type { ConvexReactClient } from 'convex/react';
import { api } from '../../../cloud/convex/_generated/api.js';
import { connectedRobot, verifiedLink } from '@/dashboards/scope';
import type { CloudSession } from './session';

export function watchRobotLink(client: ConvexReactClient, { membershipId }: CloudSession) {
	let stop: (() => void) | undefined;
	let online = client.connectionState().isWebSocketConnected;
	function reset() {
		stop?.();
		stop = undefined;
		verifiedLink.set(undefined);
		const robotId = connectedRobot.get();
		if (!online || robotId === undefined) {
			return;
		}
		const watch = client.watchQuery(api.teams.robotStatus, { membershipId, robotId, connection: crypto.randomUUID() });
		stop = watch.onUpdate(() => {
			try {
				const result = watch.localQueryResult();
				verifiedLink.set(result ? { robotId, membershipId, ...result } : undefined);
			} catch {
				verifiedLink.set(undefined);
			}
		});
	}
	const robot = connectedRobot.subscribe(reset);
	const connection = client.subscribeToConnectionState(({ isWebSocketConnected }) => {
		if (online !== isWebSocketConnected) {
			online = isWebSocketConnected;
			reset();
		}
	});
	reset();
	return () => {
		robot.unsubscribe();
		connection();
		stop?.();
		stop = undefined;
		verifiedLink.set(undefined);
	};
}
