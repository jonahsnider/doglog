import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import { currentCloudScope, cloudReadyStore, cloudSessionStore } from '@/cloud/session';
import type { DashboardSharing } from '@doglog/dashboards/dashboards/doc';
import { getRobotHost } from '@/robot-target';
import { robotTargetStore } from '@/settings';
import { createPersistedAtom } from '@/lib/persisted-store';
import type { Id } from '../../../cloud/convex/_generated/dataModel';

export const connectedRobot = createAtom<string | undefined>(undefined);
export const liveLink = createAtom<string | undefined>(undefined);
export const sharingRequested = createAtom(0);
export function requestSharing() {
	sharingRequested.set((count) => count + 1);
}
export const robotAddresses = createPersistedAtom('robot-addresses', z.record(z.string(), z.uuid()), {});
export const robotLinks = createPersistedAtom('robot-links', z.record(z.string(), z.string()), {});
export const verifiedLink = createAtom<
	{ robotId: string; membershipId: Id<'memberships'>; id: Id<'robotLinks'> | null; ours: boolean } | undefined
>(undefined);

/** Only for display and offline edits. The transport always waits for a live identity. */
function currentRobotId(): string | undefined {
	const host = getRobotHost(robotTargetStore.get());
	return connectedRobot.get() ?? (host === undefined ? undefined : robotAddresses.get()[host]);
}

export function sharingScope(): string | undefined {
	const id = currentRobotId();
	return id === undefined ? undefined : `robot:${id}`;
}

export function guestScope(): string | undefined {
	const robot = currentRobotId();
	if (robot === undefined) {
		return undefined;
	}
	const link = connectedRobot.get() === undefined ? robotLinks.get()[robot] : liveLink.get();
	const status = verifiedLink.get();
	if (status?.robotId === robot && status.id !== link) {
		return undefined;
	}
	return link !== undefined && link !== '' ? `guest:${link}` : undefined;
}

export function isGuest(scope: string | undefined): boolean {
	return scope?.startsWith('guest:') === true;
}

export function bridgeScope(): string | undefined {
	const link = verifiedLink.get();
	return link?.ours === true &&
		link.robotId === connectedRobot.get() &&
		link.membershipId === cloudSessionStore.get()?.membershipId &&
		cloudReadyStore.get() &&
		guestScope() === `guest:${link.id}`
		? currentCloudScope()
		: undefined;
}

/** The same Cloud document can have independent guest copies from several link lifetimes. */
export function localId(scope: string | undefined, id: string): string {
	return isGuest(scope) ? `${scope}:${id}` : id;
}

export function wireId(id: string): string {
	return id.startsWith('guest:') ? id.slice(id.lastIndexOf(':') + 1) : id;
}

export function isShown({ scope, deletedAt }: DashboardSharing): boolean {
	return (
		scope === undefined ||
		(deletedAt === undefined && (scope === sharingScope() || scope === guestScope() || scope === currentCloudScope()))
	);
}
