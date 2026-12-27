import { useSelector } from '@tanstack/react-store';
import { useMutation } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useEffect } from 'react';
import { api } from '../../../cloud/convex/_generated/api';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { verifiedLink } from '@/dashboards/scope';
import { robotNetwork } from '@/sharing/robot-identity';
import { offer, provisionTopic, seal } from '@/systemcore/provision';
import { decodeConnection, type StoredConnection } from '@/storage/connection';
import { systemcoreSecret, type TeamCodec } from './codec';
import { teamSecretStore, teamCodecStore } from './team-secret';
import type { CloudSession } from './session';

type Device = { linkId: Id<'robotLinks'>; hash: string; key: string };
let localSystemcore: Device | undefined;

export function useSystemcore(session: CloudSession, codec: TeamCodec) {
	const nt = useSelector(robotNetwork);
	const link = useSelector(verifiedLink);
	const register = useMutation(api.teams.registerSystemcore);
	const { teamId, membershipId } = session;
	useEffect(() => {
		if (!nt || link?.ours !== true || link.id === null || link.membershipId !== membershipId) {
			return undefined;
		}
		const linkId = link.id;
		const prefix = `${provisionTopic(link.robotId) + linkId}/`;
		const topic = `${prefix}activate`;
		let current: Device | undefined;
		let retry: ReturnType<typeof setTimeout> | undefined;
		function reset() {
			clearTimeout(retry);
			current = undefined;
			localSystemcore = undefined;
		}
		async function setup(device: Device) {
			if (!nt || current !== device) {
				return;
			}
			try {
				const secret = teamSecretStore.get();
				if (codec.encrypted && secret?.teamId !== teamId) {
					return;
				}
				const signalKey =
					codec.encrypted && secret ? await systemcoreSecret(teamId, secret.secret, linkId, codec.epoch) : undefined;
				const relaySettings = await seal(device.key, {
					teamId,
					linkId,
					epoch: codec.epoch,
					zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
					signalKey,
				});
				if (current !== device || verifiedLink.get() !== link) {
					return;
				}
				await register({ linkId, epoch: codec.epoch, hash: device.hash, relaySettings });
				if (current !== device) {
					return;
				}
				await nt.publish(topic, 'string', { persistent: true });
				if (current === device && nt.isConnected()) {
					nt.setValue(topic, device.hash);
					localSystemcore = device;
				}
			} catch {
				if (current === device) {
					retry = setTimeout(() => void setup(device), 10000);
				}
			}
		}
		const stop = nt.subscribe(
			`${prefix}offer`,
			{},
			{
				value(name, _, value) {
					if (name !== `${prefix}offer` || typeof value !== 'string') {
						return;
					}
					reset();
					try {
						const data = offer.parse(JSON.parse(value));
						current = { ...data, linkId };
						void setup(current);
					} catch {
						// Ignore malformed announcements on the robot network.
					}
				},
				unannounce(name) {
					if (name === `${prefix}offer`) {
						reset();
					}
				},
			},
		);
		return () => {
			stop();
			reset();
			nt.unpublish(topic);
		};
	}, [nt, link, teamId, membershipId, codec, register]);
}

export async function uploadSettings(
	linkId: Id<'robotLinks'>,
	hash: string,
	teamId: string,
	epoch: number,
	stored: StoredConnection | null | undefined,
) {
	const device = localSystemcore;
	const codec = teamCodecStore.get();
	if (!device || device.linkId !== linkId || device.hash !== hash || verifiedLink.get()?.id !== linkId) {
		throw new ConvexError('Connect directly to this Systemcore to enable uploads.');
	}
	if (codec === undefined || codec === 'needs-secret' || codec.epoch !== epoch) {
		throw new ConvexError('Check your team secret.');
	}
	const storage = stored && (await decodeConnection(codec, stored));
	if (!storage || storage.restriction === 'read-only') {
		throw new ConvexError('Connect writable team storage first.');
	}
	return seal(device.key, { linkId, teamId, epoch, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, storage });
}
