// Turning end-to-end encryption on or off and replacing the team secret, see the team-secret spec
import type { ConvexReactClient } from 'convex/react';
import { LoroDoc } from 'loro-crdt';
import { decodeConnection, encodeConnection } from '@/storage/connection';
import { api } from '../../../cloud/convex/_generated/api.js';
import { projectPurpose } from './cloud-robot-sync';
import { createTeamSecret, plainCodec, secretCheck, secretCodec, type TeamCodec, teamSecretStore } from './team-secret';

/** Matches the page size of `cloudDashboards.pull` */
const pullLimit = 100;

interface Team {
	id: string;
	epoch: number;
}

/** A dashboard as one snapshot from every update Cloud has, and the last of them, which it must still be */
async function readDashboard(client: ConvexReactClient, codec: TeamCodec, dashboardId: string) {
	const doc = new LoroDoc();
	let after = 0;
	for (;;) {
		// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Each page starts after the last
		const page = await client.query(api.cloudDashboards.pull, { dashboardId, after }); // oxlint-disable-line no-await-in-loop
		if (!page || page.length === 0) {
			break;
		}
		// oxlint-disable-next-line no-await-in-loop
		doc.importBatch(await Promise.all(page.map((update) => codec.decode(`dashboard:${dashboardId}`, update))));
		after = page.at(-1)!.seq;
		if (page.length < pullLimit) {
			break;
		}
	}
	return { snapshot: doc.export({ mode: 'snapshot' }), seq: after };
}

/**
 * Replace every Cloud dashboard, robot project, and the storage connection with copies for a new mode: encrypted with `secret`, or
 * readable when it's `null`. This device keeps the new secret.
 */
async function changeTo(client: ConvexReactClient, team: Team, current: TeamCodec, secret: string | null) {
	const epoch = team.epoch + 1;
	const next = secret === null ? plainCodec(epoch) : await secretCodec(team.id, secret, epoch);
	const listed = (await client.query(api.cloudDashboards.list, {})) ?? [];
	const dashboards = await Promise.all(
		listed.map(async ({ dashboardId, seq }) => {
			const read = await readDashboard(client, current, dashboardId);
			if (read.seq !== seq) {
				throw new Error('Your team’s dashboards changed. Try again.');
			}
			const { iv, data } = await next.encode(`dashboard:${dashboardId}`, read.snapshot);
			return { dashboardId, seq, iv, data };
		}),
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
	const stored = await client.query(api.storage.get, {});
	const storage = stored ? await encodeConnection(next, await decodeConnection(current, stored)) : undefined;
	await client.mutation(api.teams.setEncryption, {
		epoch: team.epoch,
		secretCheck: secret === null ? null : await secretCheck(team.id, secret),
		dashboards,
		robotProjects,
		storage,
	});
	teamSecretStore.set(secret === null ? null : { teamId: team.id, secret });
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
	teamSecretStore.set({ teamId: team.id, secret });
}
