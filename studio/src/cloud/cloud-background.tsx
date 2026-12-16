import { watchRobotLink } from './robot-links';
import { ConvexAuthProvider } from '@convex-dev/auth/react';
import * as Sentry from '@sentry/react';
import { useMatches } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { invoke } from '@tauri-apps/api/core';
import { useConvex, useConvexAuth, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { base64ToUint8Array, uint8ArrayToBase64 } from 'uint8array-extras';
import { type ReactNode, useEffect, useState } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { cloudCompatibility } from '../../../cloud/convex/compatibility';
import { startCloudPresence } from './cloud-presence';
import { startCloudRobotSync } from './cloud-robot-sync';
import { startCloudSync } from './cloud-sync';
import { cloudClient } from './deployment';
import {
	cloudAccountStore,
	cloudOutdatedStore,
	type CloudSession,
	cloudReadyStore,
	cloudSessionStore,
	teamDefaultsStore,
} from './session';
import {
	isCurrentSecret,
	plainCodec,
	secretCodec,
	type TeamCodec,
	teamCodecStore,
	teamSecretStore,
} from './team-secret';
import { clearTeamStorage, teamStorageStore, useTeamStorage } from '@/storage/team-storage';
import { CloudRunsSync } from '@/storage/cloud-runs-sync';
import { clearCloudProjects, cloudProjectsStore } from '@/three/cloud-robots';
import { TeamStorageSync } from '@/storage/team-storage-sync';
import { toastManager } from '@/components/toast';
import { checkOrInstallUpdate } from '@/updater';

const outdatedToastId = 'cloud-outdated';

function setNativeCrashIdentity(userId: Id<'users'> | null, teamId: Id<'teams'> | null) {
	if (STUDIO_NATIVE) {
		void invoke('set_crash_report_identity', { userId, teamId }).catch(() => {});
	}
}

/** Signs in to Cloud for the whole app, and keeps the team's dashboards and storage available while signed in */
export function CloudProvider({ children }: { children: ReactNode }) {
	// Only the desktop app should redeem its code. The provider reads ambientSignIns once, so remount
	// it when leaving the handoff page to enable OAuth in the rest of the website.
	const handoff = useMatches({ select: (matches) => matches.at(-1)?.routeId === '/desktop-sign-in' });
	return (
		<ConvexAuthProvider
			key={handoff ? 'handoff' : 'app'}
			client={cloudClient}
			api={api.auth}
			ambientSignIns={handoff ? [] : undefined}
		>
			<CloudBackground />
			{children}
		</ConvexAuthProvider>
	);
}

function CloudBackground() {
	const { isLoading, isAuthenticated } = useConvexAuth();
	useEffect(() => {
		if (!isLoading && !isAuthenticated) {
			setNativeCrashIdentity(null, null);
			cloudAccountStore.set(null);
			cloudSessionStore.set(null);
			teamDefaultsStore.set(null);
			teamSecretStore.set(null);
			clearTeamStorage();
			clearCloudProjects();
		}
	}, [isAuthenticated, isLoading]);
	return isAuthenticated ? <SignedIn /> : null;
}

function SignedIn() {
	const account = useQuery(api.users.getCurrent);
	const minimum = useQuery(api.compatibility.get);
	const team = useQuery(api.teams.getMine);
	const userId = account?.id;
	const teamId = userId === undefined ? undefined : team?.id;
	const identitySettled = account === null || (userId !== undefined && team !== undefined);
	const signedInSession = useSelector(cloudSessionStore);
	useEffect(() => {
		Sentry.setUser(userId === undefined ? null : { id: userId });
		Sentry.setTag('cloud.team_id', teamId);
		// A new window still loading its queries must not overwrite another window's process-wide identity.
		if (identitySettled) {
			setNativeCrashIdentity(userId ?? null, teamId ?? null);
		}
		return () => {
			Sentry.setUser(null);
			Sentry.setTag('cloud.team_id', undefined);
		};
	}, [userId, teamId, identitySettled]);
	useEffect(() => {
		if (account !== undefined) {
			cloudAccountStore.set(account);
		}
	}, [account]);
	useEffect(() => {
		if (account === null || team === null) {
			cloudSessionStore.set(null);
			teamDefaultsStore.set(null);
			teamSecretStore.set(null);
			clearTeamStorage();
			clearCloudProjects();
		} else if (account && team) {
			const storageTeam = teamStorageStore.get()?.teamId;
			if (storageTeam !== undefined && storageTeam !== team.id) {
				clearTeamStorage();
			}
			const robotsTeam = cloudProjectsStore.get()?.teamId;
			if (robotsTeam !== undefined && robotsTeam !== team.id) {
				clearCloudProjects();
			}
			const { teamNumber } = team.defaults;
			teamDefaultsStore.set((current) => (current?.teamNumber === teamNumber ? current : { teamNumber }));
			const session = { userId: account.id, teamId: team.id, membershipId: team.membershipId };
			cloudSessionStore.set((current) =>
				current?.userId === session.userId &&
				current.teamId === session.teamId &&
				current.membershipId === session.membershipId
					? current
					: session,
			);
		}
	}, [account, team]);
	return team && account && signedInSession?.userId === account.id && signedInSession.teamId === team.id ? (
		<TeamAccess minimum={minimum} team={team} session={signedInSession} />
	) : null;
}

type Team = NonNullable<FunctionReturnType<typeof api.teams.getMine>>;

/** How this device reads and sends the team's dashboards and storage, see the team-secret spec */
async function teamCodec(
	teamId: string,
	epoch: number,
	check: string | null,
	secret: string | undefined,
): Promise<TeamCodec | 'needs-secret'> {
	if (check === null) {
		return plainCodec(epoch);
	}
	if (secret === undefined || !(await isCurrentSecret(teamId, secret, base64ToUint8Array(check).buffer))) {
		return 'needs-secret';
	}
	return secretCodec(teamId, secret, epoch);
}

function TeamAccess({ team, session, minimum }: { team: Team; session: CloudSession; minimum: number | undefined }) {
	const client = useConvex();
	useEffect(() => watchRobotLink(client, session), [client, session]);

	const stored = useSelector(teamSecretStore);
	const secret = stored?.teamId === team.id ? stored.secret : undefined;
	const { id: teamId, epoch } = team;
	// Compared as text, since the team's query gives a new buffer on every change
	const check = team.secretCheck && uint8ArrayToBase64(team.secretCheck);
	const key = JSON.stringify([teamId, epoch, check, secret]);
	const [result, setResult] = useState<{ key: string; codec: TeamCodec | 'needs-secret' }>();
	const codec = result?.key === key ? result.codec : undefined;
	const hasOtherSecret = stored !== null && secret === undefined;

	useEffect(() => {
		let active = true;
		const resolve = async () => {
			const resolved = await teamCodec(teamId, epoch, check, secret);
			if (!active) {
				return;
			}
			// A secret for another team, or one the team stopped using or replaced, is deleted
			if (hasOtherSecret || (secret !== undefined && (resolved === 'needs-secret' || !resolved.encrypted))) {
				teamSecretStore.set(null);
			}
			// Without the secret, the device doesn't show the storage, see the team-secret spec
			if (resolved === 'needs-secret') {
				clearTeamStorage();
			}
			setResult({ key: JSON.stringify([teamId, epoch, check, secret]), codec: resolved });
		};
		void resolve();
		return () => {
			active = false;
		};
	}, [check, epoch, hasOtherSecret, secret, teamId]);
	useEffect(() => {
		teamCodecStore.set(codec);
	}, [codec]);
	useEffect(() => () => teamCodecStore.set(undefined), []);

	const outdated = minimum !== undefined && minimum > cloudCompatibility;
	useEffect(() => {
		cloudOutdatedStore.set(outdated);
		if (outdated) {
			toastManager.update(outdatedToastId, {
				type: 'warning',
				title: 'Update Studio to keep syncing with DogLog Cloud',
				description: 'Your team’s dashboards won’t sync until you update.',
				actionProps: { children: 'Update', onClick: () => void checkOrInstallUpdate() },
				timeout: 0,
			});
		}
		return () => {
			cloudOutdatedStore.set(false);
			toastManager.close(outdatedToastId);
		};
	}, [outdated]);

	// Syncing waits until Cloud says it works with this version, see `cloudCompatibility`
	return typeof codec === 'object' && minimum !== undefined && !outdated ? (
		<CloudSync session={session} codec={codec} />
	) : null;
}

function CloudSync({ session, codec }: { session: CloudSession; codec: TeamCodec }) {
	const client = useConvex();
	const storage = useTeamStorage();

	useEffect(() => {
		const update = () => cloudReadyStore.set(client.connectionState().isWebSocketConnected);
		update();
		const unsubscribe = client.subscribeToConnectionState(update);
		return () => {
			unsubscribe();
			cloudReadyStore.set(false);
		};
	}, [client]);

	useEffect(() => {
		// One window per device syncs, the others follow its changes through local storage
		const controller = new AbortController();
		let stop: (() => void) | undefined;
		navigator.locks
			.request(
				`doglog-cloud-sync:${client.url}`,
				{ signal: controller.signal },
				() =>
					new Promise<void>((resolve) => {
						stop = startCloudSync(client, session, codec);
						controller.signal.addEventListener('abort', () => resolve(), { once: true });
					}),
			)
			.catch(() => {
				// Aborted before this window got the lock
			});
		return () => {
			controller.abort();
			stop?.();
		};
	}, [client, codec, session]);

	// Every window shares its own presence
	useEffect(() => startCloudPresence(client, session, codec), [client, codec, session]);
	// Every window keeps the robot projects in memory, one downloads their models, see `@/three/cloud-robots`
	useEffect(() => startCloudRobotSync(client, session, codec), [client, codec, session]);

	return (
		<>
			<TeamStorageSync teamId={session.teamId} codec={codec} />
			{storage?.teamId === session.teamId && <CloudRunsSync teamId={session.teamId} codec={codec} />}
		</>
	);
}
