import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { relayAvailability } from '@/relay/destinations';
import { relayRobots, relaySupported } from '@/relay/state';

function linkedRobots() {
	if (!relaySupported) {
		throw new AgentError('This device does not support Relay.');
	}
	const robots = relayRobots.get();
	if (robots === undefined) {
		throw new AgentError('Open Cloud and check that you are signed in to a team with access to Relay.');
	}
	return robots;
}

export function requireRelayRobot(relayId: string) {
	const robot = linkedRobots().find(({ id }) => id === relayId);
	if (!robot) {
		throw new AgentError('No linked robot has that ID. Check `relay_list`.');
	}
	if (!robot.enabled) {
		throw new AgentError('Relay is disabled for this robot. Check Linked robots in Cloud.');
	}
	return robot;
}

export const relayHandlers: Pick<Handlers, 'relay_list'> = {
	relay_list: () => ({
		robots: linkedRobots().map((robot) => ({
			id: robot.id,
			name: robot.name,
			status: relayAvailability(robot),
		})),
	}),
};
