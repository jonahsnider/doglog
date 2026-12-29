// Cloud state the rest of Studio reads, kept free of Convex imports so dashboards can use it without loading Cloud
import { unitPreferences } from '@doglog/dashboards/data/unit-preferences';
import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import { toastManager } from '@/components/toast';
import { createPersistedAtom } from '@/lib/persisted-store';
import type { Id } from '../../../cloud/convex/_generated/dataModel';

const idSchema = <Table extends 'users' | 'teams' | 'memberships'>() =>
	z.custom<Id<Table>>((value) => typeof value === 'string');

/** The signed-in profile, including accounts without a team or a display name. Kept while offline. */
export const cloudAccountStore = createPersistedAtom(
	'cloud-account',
	z
		.object({
			displayName: z.string().nullable(),
			id: idSchema<'users'>().optional(),
			units: unitPreferences.optional(),
		})
		.nullable(),
	null,
);

// Only publish a resolved identity to the mobile apps. The saved account may be stale.
export const crashIdentityStore = createAtom<{ userId: Id<'users'>; teamId: Id<'teams'> | null } | null>(null);

const sessionSchema = z
	.object({ userId: idSchema<'users'>(), teamId: idSchema<'teams'>(), membershipId: idSchema<'memberships'>() })
	.nullable()
	.catch(null);

/**
 * The signed-in account's team membership, kept while offline. Cleared on sign-out, which hides the team's dashboards.
 * Shared by every window.
 */
export const cloudSessionStore = createPersistedAtom('cloud-session', sessionSchema, null);

export type CloudSession = NonNullable<z.infer<typeof sessionSchema>>;

/**
 * Settings the signed-in account's team chose for every member, used where the member hasn't set their own.
 * Kept while offline, ex. at competitions, and cleared on sign-out or when leaving the team.
 */
export const teamDefaultsStore = createPersistedAtom(
	'cloud-team-defaults',
	z.object({ teamId: idSchema<'teams'>().optional(), teamNumber: z.number().nullable() }).nullable().catch(null),
	null,
);

/** Whether this window is connected to Cloud and can read the team's dashboards, so they can be shared and closed */
export const cloudReadyStore = createAtom(false);

/** Whether Cloud no longer syncs with this version of Studio, which treats it as disconnected until it's updated */
export const cloudOutdatedStore = createAtom(false);

/** The sharing scope of a team's Cloud dashboards, see `DashboardSharing` */
export function cloudScope(teamId: string): string {
	return `cloud:${teamId}`;
}

/** Team dashboard changes that reach everyone need a live Cloud connection and aren't queued. Shows why when there's none. */
export function requireCloud(needed: boolean, action: string): boolean {
	if (!needed || cloudReadyStore.get()) {
		return true;
	}
	toastManager.add({
		type: 'error',
		title: cloudOutdatedStore.get() ? `Update Studio to ${action}` : `Connect to DogLog Cloud to ${action}`,
	});
	return false;
}

export function isCloudScope(scope: string | undefined): boolean {
	return scope?.startsWith('cloud:') === true;
}

export function currentCloudScope(): string | undefined {
	const session = cloudSessionStore.get();
	return session ? cloudScope(session.teamId) : undefined;
}
