import { useSystemcore } from './systemcore';
import { iosCloud } from '@/embed/mode';
import { startRelay } from '@/relay/manager';
import { watchRobotLink } from './robot-links';
import { startManagedSync } from './managed-extensions';
import { ConvexAuthProvider, useAuthToken } from '@convex-dev/auth/react';
import * as Sentry from '@sentry/react';
import { useMatches } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { invoke } from '@tauri-apps/api/core';
import { useConvex, useConvexAuth, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import { type ReactNode, useEffect, useState } from 'react';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { cloudCompatibility } from '../../../cloud/convex/compatibility';
import { startCloudPresence } from './cloud-presence';
import { startCloudExtensionSync } from './cloud-extensions';
import { startCloudRobotSync } from './cloud-robot-sync';
import { startCloudSync } from './cloud-sync';
import { cloudClient } from './deployment';
import {
	cloudAccountStore,
	crashIdentityStore,
	cloudOutdatedStore,
	type CloudSession,
	cloudReadyStore,
	cloudSessionStore,
	teamDefaultsStore,
} from './session';
import {
	clearTeamSecret,
	discardTeamSecret,
	resolveTeamAccess,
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
	} else if (iosCloud) {
		crashIdentityStore.set(userId ? { userId, teamId } : null);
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
			void clearTeamSecret();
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
			void clearTeamSecret();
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
			teamDefaultsStore.set((current) =>
				current?.teamId === team.id && current.teamNumber === teamNumber ? current : { teamId: team.id, teamNumber },
			);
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

function TeamAccess({ team, session, minimum }: { team: Team; session: CloudSession; minimum: number | undefined }) {
	const client = useConvex();
	useEffect(() => watchRobotLink(client, session), [client, session]);

	const stored = useSelector(teamSecretStore);
	const { id: teamId, epoch } = team;
	// Compared as text, since the team's query gives a new buffer on every change
	const check = team.secretCheck && uint8ArrayToBase64(team.secretCheck);
	const key = JSON.stringify([teamId, epoch, check, stored]);
	const [result, setResult] = useState<{ key: string; codec: TeamCodec | 'needs-secret' }>();
	const codec = result?.key === key ? result.codec : undefined;

	useEffect(() => {
		let active = true;
		const resolve = async () => {
			const access = await resolveTeamAccess(teamId, epoch, check, stored);
			if (!active) {
				return;
			}
			if (!access || teamSecretStore.get() !== stored) {
				return;
			}
			if (access.discardSecret) {
				await discardTeamSecret(stored);
				return;
			}
			// Without the secret, the device doesn't show the storage, see the team-secret spec
			if (access.codec === 'needs-secret') {
				clearTeamStorage();
			}
			setResult({ key, codec: access.codec });
		};
		void resolve();
		return () => {
			active = false;
		};
	}, [check, epoch, key, stored, teamId]);
	useEffect(() => {
		teamCodecStore.set(codec);
	}, [codec]);
	useEffect(() => () => teamCodecStore.set(undefined), []);

	const token = useAuthToken();
	const outdated = minimum !== undefined && minimum > cloudCompatibility;
	useEffect(
		() => (minimum !== undefined && !outdated ? startManagedSync(client, session, token) : undefined),
		[client, session, token, minimum, outdated],
	);
	useEffect(() => {
		cloudOutdatedStore.set(outdated);
		if (outdated) {
			toastManager.update(outdatedToastId, {
				type: 'warning',
				title: 'Update Studio to keep syncing with DogLog Cloud',
				description: 'Your team’s dashboards won’t sync until you update.',
				actionProps: { children: 'Update', onClick: () => void checkOrInstallUpdate('check') },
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
	useSystemcore(session, codec);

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

	useEffect(() => startRelay(client, session, codec), [client, session, codec]);
	// Every window shares its own presence
	useEffect(() => startCloudPresence(client, session, codec), [client, codec, session]);
	// Every window keeps the robot projects in memory, one downloads their models, see `@/three/cloud-robots`
	useEffect(() => startCloudRobotSync(client, session, codec), [client, codec, session]);
	useEffect(() => startCloudExtensionSync(client, session, codec), [client, codec, session]);

	return (
		<>
			<TeamStorageSync teamId={session.teamId} codec={codec} />
			{storage?.teamId === session.teamId && <CloudRunsSync teamId={session.teamId} codec={codec} />}
		</>
	);
}
