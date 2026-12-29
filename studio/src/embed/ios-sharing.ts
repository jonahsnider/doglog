import type { FunctionReturnType } from 'convex/server';
import type { api } from '../../../cloud/convex/_generated/api.js';
import { connectedRobot, guestScope, sharingScope } from '@/dashboards/scope';
import {
	cloudAccountStore,
	cloudSessionStore,
	teamDefaultsStore,
	currentCloudScope,
	cloudScope,
} from '@/cloud/session';
import { getRobotHost } from '@/robot-target';
import { installSocket } from './ios-socket';

// The native app knows the live host. Never probe a saved team address from the library page.
export function followLiveRobot() {
	let stop: (() => void) | undefined;
	let generation = 0;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let installed = false;
	return async (target: string) => {
		const attempt = ++generation;
		clearTimeout(retry);
		stop?.();
		stop = undefined;
		const host = getRobotHost(target);
		if (host === undefined) {
			return;
		}
		if (!installed) {
			installSocket();
			installed = true;
		}
		async function connect(address: string) {
			const [{ openNt }, { identifyRobot }] = await Promise.all([
				import('@/nt/client'),
				import('@/sharing/robot-identity'),
			]);
			if (attempt !== generation) {
				return;
			}
			const client = await openNt(address);
			if (attempt !== generation) {
				client.close();
				return;
			}
			stop = identifyRobot(client, address, (connected) => {
				if (!connected && attempt === generation) {
					stop?.();
					stop = undefined;
					clearTimeout(retry);
					retry = setTimeout(() => void connect(address), 5000);
				}
			});
		}
		await connect(host);
	};
}

export function savedDashboardTeam() {
	const session = cloudSessionStore.get();
	return session && session.userId === cloudAccountStore.get()?.id ? session.teamId : undefined;
}

export function sharingDestination(team?: string) {
	if (team !== undefined) {
		return cloudScope(team);
	}
	return currentCloudScope() === undefined && connectedRobot.get() !== undefined ? sharingScope() : undefined;
}

export function canAccessScope(scope: string | undefined, team?: string) {
	if (scope === undefined) {
		return true;
	}
	if (team !== undefined && scope === cloudScope(team) && scope === currentCloudScope()) {
		return true;
	}
	return connectedRobot.get() !== undefined && (scope === sharingScope() || scope === guestScope());
}

export function nativeTeam(mine: { localQueryResult(): FunctionReturnType<typeof api.teams.getMine> | undefined }) {
	const session = cloudSessionStore.get();
	if (!session || session.userId !== cloudAccountStore.get()?.id) {
		return {};
	}
	try {
		const current = mine.localQueryResult();
		// Only the saved team's settings are available before Cloud answers. Storage still requires live access.
		if (current === undefined) {
			const defaults = teamDefaultsStore.get();
			return {
				settingsTeamId: session.teamId,
				teamNumber: defaults?.teamId === session.teamId ? defaults.teamNumber : null,
			};
		}
		if (current?.id === session.teamId && current.membershipId === session.membershipId) {
			return { current, settingsTeamId: current.id, teamNumber: current.defaults.teamNumber };
		}
	} catch {
		return {};
	}
	return {};
}
