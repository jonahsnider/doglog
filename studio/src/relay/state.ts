import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import type { Id } from '../../../cloud/convex/_generated/dataModel';

export type RelayRobot = {
	id: Id<'robotLinks'>;
	robotId: string;
	name: string;
	enabled: boolean;
	providers: { id: string; name: string; load: number; version: number }[];
	viewers: string[];
};
export type RelayStats = {
	name: string;
	relayed?: boolean;
	bytesPerSecond?: number;
	rttMs?: number;
	delayMs?: number;
	degraded?: boolean;
};
export const relaySupported =
	!STUDIO_SYSTEMCORE &&
	typeof RTCPeerConnection !== 'undefined' &&
	typeof RTCPeerConnection.prototype.createDataChannel === 'function';
export const relayVersion = 1;
export const relayRobots = createAtom<RelayRobot[] | undefined>(undefined);
export const relayViewers = createAtom<RelayStats[]>([]);
export const relayProvider = createAtom<RelayStats | undefined>(undefined);
export const relayEligible = createAtom(false);
export const relayError = createAtom<string | undefined>(undefined);
export const relayPausedUntil = createPersistedAtom('relay-pause', z.number(), 0);
export const lastRelayTarget = createPersistedAtom('relay-target', z.string(), '');
export function remoteHost(robot: RelayRobot) {
	return `relay:${robot.id}:${encodeURIComponent(robot.name)}`;
}
export function remoteId(host: string) {
	return host.startsWith('relay:') ? host.split(':')[1] : undefined;
}
export function remoteName(host: string) {
	const id = remoteId(host);
	if (id === undefined) {
		return undefined;
	}
	const current = relayRobots.get()?.find((r) => r.id === id);
	if (current) {
		return current.name;
	}
	try {
		return decodeURIComponent(host.split(':')[2] ?? id);
	} catch {
		return id;
	}
}
