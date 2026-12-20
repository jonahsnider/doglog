// Turning end-to-end encryption on or off and replacing the team secret, see the team-secret spec
import type { ConvexReactClient } from 'convex/react';
import { LoroDoc } from 'loro-crdt';
import { decodeConnection, encodeConnection } from '@/storage/connection';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { extensionPurpose } from './cloud-extensions';
import { projectPurpose } from './cloud-robot-sync';
import { joinEncoded, teamSocket, splitEncoded } from './dashboard-socket';
import { createTeamSecret, plainCodec, secretCheck, secretCodec, type TeamCodec, saveTeamSecret } from './team-secret';

interface Team {
	id: string;
	membershipId: Id<'memberships'>;
	epoch: number;
}

const changedError = 'Your team’s dashboards changed. Try again.';

/**
 * Stage a dashboard for the next epoch as one snapshot of every update Cloud has, encoded with `next`. Returns the
 * receipt `teams.setEncryption` needs. Uploads to it pause until the change finishes or its receipt expires.
 */
async function stageDashboard(
	openDashboard: ReturnType<typeof teamSocket>,
	current: TeamCodec,
	next: TeamCodec,
	dashboardId: string,
): Promise<string> {
	const doc = new LoroDoc();
	let seq = 0;
	let caughtUp!: () => void;
	let failed!: (error: Error) => void;
	const ready = new Promise<void>((resolve, reject) => {
		caughtUp = resolve;
		failed = reject;
	});
	const socket = openDashboard(dashboardId, {
		after: () => 0,
		async update(updateSeq, data) {
			// An update this device can't read closes the connection, so it isn't left out
			doc.import(await current.decode(`dashboard:${dashboardId}`, splitEncoded(current, data)));
			seq = updateSeq;
		},
		ready: () => caughtUp(),
		close: () => failed(new Error(changedError)),
	});
	try {
		await ready;
		// Read together, so the snapshot has exactly the updates through `baseSeq`
		const baseSeq = seq;
		const snapshot = doc.export({ mode: 'snapshot' });
		const reply = await socket.request({
			type: 'stage',
			baseSeq,
			data: joinEncoded(await next.encode(`dashboard:${dashboardId}`, snapshot)),
		});
		if (reply.type !== 'staged') {
			throw new Error(changedError);
		}
		return reply.receipt;
	} finally {
		socket.close();
	}
}

/**
 * Replace every Cloud dashboard, robot project, extension, and the storage connection with copies for a new mode: encrypted with `secret`, or
 * readable when it's `null`. This device keeps the new secret.
 */
async function changeTo(client: ConvexReactClient, team: Team, current: TeamCodec, secret: string | null) {
	const epoch = team.epoch + 1;
	const next = secret === null ? plainCodec(epoch) : await secretCodec(team.id, secret, epoch);
	const listed = (await client.query(api.cloudDashboards.list, {})) ?? [];
	// Cloud refuses the change if a dashboard changed since
	const openDashboard = teamSocket(client, team.membershipId, team.epoch);
	const receipts = await Promise.all(
		listed.map(({ dashboardId }) => stageDashboard(openDashboard, current, next, dashboardId)),
	);
	const listedProjects = (await client.query(api.robotProjects.list, {})) ?? [];
	const robotProjects = await Promise.all(
		listedProjects.map(async ({ projectId, revision }) => {
			const project = await client.query(api.robotProjects.get, { projectId });
			if (project?.revision !== revision) {
				throw new Error('Your team’s robot projects changed. Try again.');
			}
			const bytes = await current.decode(projectPurpose(projectId), project);
			const { iv, data } = await next.encode(projectPurpose(projectId), bytes);
			return { projectId, revision, iv, data };
		}),
	);
	const listedExtensions = (await client.query(api.extensions.list, {})) ?? [];
	const extensions = await Promise.all(
		listedExtensions.map(async (row) => {
			const { key, revision } = row;
			const purpose = extensionPurpose(key, revision);
			const { iv, data } = await next.encode(purpose, await current.decode(purpose, row));
			return { key, revision, iv, data };
		}),
	);
	const stored = await client.query(api.storage.get, {});
	const storage = stored ? await encodeConnection(next, await decodeConnection(current, stored)) : undefined;
	await client.mutation(api.teams.setEncryption, {
		epoch: team.epoch,
		secretCheck: secret === null ? null : await secretCheck(team.id, secret),
		receipts,
		robotProjects,
		extensions,
		storage,
	});
	await saveTeamSecret(team.id, epoch, secret);
}

/** Turn on end-to-end encryption, or replace the secret from a device that has it */
export function encryptWithNewSecret(client: ConvexReactClient, team: Team, current: TeamCodec): Promise<void> {
	return changeTo(client, team, current, createTeamSecret());
}

export function turnOffEncryption(client: ConvexReactClient, team: Team, current: TeamCodec): Promise<void> {
	return changeTo(client, team, current, null);
}

/** Replace the secret when no admin's device has it, which deletes the team's Cloud dashboards and storage connection */
export async function resetTeamSecret(client: ConvexReactClient, team: Team): Promise<void> {
	const secret = createTeamSecret();
	await client.mutation(api.teams.resetSecret, { epoch: team.epoch, secretCheck: await secretCheck(team.id, secret) });
	await saveTeamSecret(team.id, team.epoch + 1, secret);
}
