// Studio's Cloud commands, see `@/agent/cloud-commands`. Most run in Cloud as the signed-in member, see `run` in
// `cloud/convex/mcp.ts`. The ones that need the team secret or this device work like Studio's own pages instead.
import { ConvexError } from 'convex/values';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import {
	type CloudCommandName,
	holdsTeamSecret,
	mergeConnection,
	publicConnection,
} from '@doglog/dashboards/agent/cloud-commands';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { getRouter } from '@/agent/dashboard-handlers';
import { isCurrentSecret, linkSecret, teamCodecStore, saveTeamSecret } from '@/cloud/team-secret';
import { saveAgentFile } from '@/data/export-live';
import { getSources } from '@/data/source';
import type { CheckStep } from '@/storage/check';
import { encodeConnection } from '@/storage/connection';
import { teamStorageStore } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';

/** Cloud's client, loaded once a Cloud command runs */
const cloudClient = async () => (await import('@/cloud/deployment')).cloudClient;

type CloudHandlers = Pick<Handlers, CloudCommandName>;
/** What a Cloud command returns in Studio */
type CloudResult<Name extends CloudCommandName> = Awaited<ReturnType<Handlers[Name]>>;

/** What each step of Studio's storage check does, see `checkConnection()` */
const checkSteps: Record<CheckStep, string> = {
	list: "list the storage's files",
	write: 'write a test file',
	read: 'read the test file back',
	delete: 'delete the test file',
};

const secretMessage =
	"The input has a team secret, the part of an invite or Add a device link after `#`, which Studio never sends to Cloud. Send it without that part. The call didn't do anything.";

function cloudError(error: unknown): unknown {
	return error instanceof ConvexError && typeof error.data === 'string' ? new AgentError(error.data) : error;
}

/** Run a Cloud command in Cloud as the signed-in member, returning what its output lists */
async function inCloud<Name extends CloudCommandName>(
	name: Name,
	args: Record<string, unknown>,
): Promise<CloudResult<Name>> {
	if (holdsTeamSecret(args)) {
		throw new AgentError(secretMessage);
	}
	const client = await cloudClient();
	try {
		// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Cloud parses it with the command's output, see `runCommand` there
		return (await client.action(api.mcp.run, { name, args })) as CloudResult<Name>;
	} catch (error) {
		throw cloudError(error);
	}
}

const viaCloud =
	<Name extends CloudCommandName>(name: Name) =>
	(input: Record<string, unknown>) =>
		inCloud(name, input);

/** The team's codec, once this device can read what end-to-end encryption hides from Cloud */
function readableCodec() {
	const codec = teamCodecStore.get();
	if (codec === 'needs-secret') {
		throw new AgentError(
			"The team uses end-to-end encryption and this device doesn't have the team secret. Ask the user to add this device from Studio's Cloud page on a device that has it.",
		);
	}
	if (codec === undefined) {
		throw new AgentError("Studio isn't connected to a Cloud team, sign in and join one from Studio's Cloud page.");
	}
	return codec;
}

/** With end-to-end encryption, an invite link has the team secret, so the user sees it on the Cloud page instead */
async function invite(issue: boolean) {
	const codec = teamCodecStore.get();
	if (codec === 'needs-secret' || (typeof codec === 'object' && codec.encrypted)) {
		readableCodec();
		const client = await cloudClient();
		try {
			const token = issue ? await client.mutation(api.invites.issue, {}) : await client.query(api.invites.getMine, {});
			if (token === null) {
				return { link: null };
			}
		} catch (error) {
			throw cloudError(error);
		}
		await getRouter().navigate({ to: '/cloud' });
		return { shown: true as const };
	}
	return inCloud(issue ? 'invite_create' : 'invite_get', {});
}

/** Open a Cloud run's logs from the team's storage, like opening it from the Logs page, for `source_update` */
export async function openCloudRun(runId: string): Promise<void> {
	const [{ cloudRunsStore }, { fetchRuns }, { cloudRuns }, { openRun }] = await Promise.all([
		import('@/storage/cloud-runs'),
		import('@/storage/cloud-runs-fetch'),
		import('@/storage/runs'),
		import('@/storage/open-run'),
	]);
	const find = () => {
		const cloud = cloudRunsStore.get();
		return cloud && cloudRuns(cloud, undefined).find((run) => run.id === runId);
	};
	if (cloudRunsStore.get() === undefined) {
		throw new AgentError("Studio hasn't loaded the team's runs. Check that it's signed in to Cloud.");
	}
	// Older runs aren't on every device
	if (find() === undefined) {
		await fetchRuns([runId]);
	}
	const run = find();
	if (run === undefined) {
		throw new AgentError(`The team has no run \`${runId}\`, see \`run_list\`.`);
	}
	if (teamStorageStore.get() === null) {
		throw new AgentError("Studio can't reach the team's storage. Check its connection on Studio's Cloud page.");
	}
	if (run.logs.length === 0) {
		throw new AgentError('The run has no logs.');
	}
	const before = getSources().logs.length;
	void openRun(run);
	if (getSources().logs.length === before) {
		throw new AgentError("Studio couldn't open the run's logs, it showed the user why.");
	}
}

export const cloudHandlers: Omit<CloudHandlers, `robot_${string}`> = {
	account_get: viaCloud('account_get'),
	account_update: viaCloud('account_update'),
	team_get: viaCloud('team_get'),
	team_create: viaCloud('team_create'),
	team_update: viaCloud('team_update'),
	member_list: viaCloud('member_list'),
	// Like opening the link in Studio: joins with its invite, then keeps its secret, see `SecretFromLink`
	member_create: async ({ invite: link }) => {
		const url = URL.canParse(link.trim()) ? new URL(link.trim()) : undefined;
		// react-doctor-disable-next-line react-doctor/url-prefilled-privileged-action -- The link is the agent's input, not the page's URL, and joining only happens when an agent calls `member_create`
		const token = url ? url.searchParams.get('invite') : link.trim();
		if (token === null || token === '') {
			throw new AgentError("That link isn't an invite link, which has `?invite=` in it.");
		}
		const team = await inCloud('member_create', { invite: token });
		const secret = url && linkSecret(url.hash);
		const joined = await (await cloudClient()).query(api.teams.getMine, {});
		if (
			secret !== undefined &&
			joined !== null &&
			joined.secretCheck !== null &&
			(await isCurrentSecret(joined.id, secret, joined.secretCheck))
		) {
			await saveTeamSecret(joined.id, joined.epoch, secret);
		}
		return team;
	},
	member_update: viaCloud('member_update'),
	member_delete: viaCloud('member_delete'),

	invite_get: () => invite(false),
	invite_create: () => invite(true),
	invite_delete: viaCloud('invite_delete'),

	// Cloud can't read an encrypted team's connection, but this device can
	storage_get: async () => {
		const reply = await inCloud('storage_get', {});
		const stored = teamStorageStore.get();
		const codec = teamCodecStore.get();
		if (reply.encrypted !== true || stored === null || typeof codec !== 'object') {
			return reply;
		}
		return { connection: publicConnection(stored.connection) };
	},
	// Checks the connection like the storage settings do before saving it, encrypted when the team uses end-to-end
	// encryption
	storage_update: async (changes) => {
		const codec = readableCodec();
		const client = await cloudClient();
		const team = await client.query(api.teams.getMine, {});
		if (team?.role !== 'admin') {
			throw new AgentError(team ? 'Only team admins can do that.' : "You're not on a team.");
		}
		const stored = teamStorageStore.get();
		const merged = mergeConnection(stored?.teamId === team.id ? stored.connection : null, changes);
		if ('error' in merged) {
			throw new AgentError(merged.error);
		}
		const { connection } = merged;
		if (connection.kind === 'sftp' && !STUDIO_DESKTOP) {
			throw new AgentError("Browsers can't open SSH connections, so only the desktop app can connect SFTP storage.");
		}
		const { checkConnection } = await import('@/storage/check');
		const checked = await checkConnection(connection);
		const warnings = [];
		if (!checked.ok) {
			connection.restriction ??= checked.restriction;
			warnings.push(`Studio couldn't ${checkSteps[checked.step]}: ${checked.message} ${checked.hint}`);
		}
		if (checked.cors) {
			warnings.push(`${checked.cors.message} ${checked.cors.hint}`);
		}
		try {
			await client.mutation(api.storage.save, {
				epoch: codec.epoch,
				stored: await encodeConnection(codec, connection),
			});
		} catch (error) {
			throw cloudError(error);
		}
		return {
			connection: publicConnection(connection),
			...(warnings.length > 0 && { warning: warnings.join(' ') }),
		};
	},
	storage_delete: viaCloud('storage_delete'),

	run_list: viaCloud('run_list'),
	run_get: viaCloud('run_get'),
	run_update: viaCloud('run_update'),
	run_delete: viaCloud('run_delete'),
	file_list: viaCloud('file_list'),
	// The desktop app reads any storage itself, so it saves the file instead of linking to it
	file_get: async ({ fileId, ...input }) => {
		const file = await inCloud('file_get', { fileId });
		if (!STUDIO_DESKTOP || file.path === undefined) {
			return file;
		}
		const stored = teamStorageStore.get();
		if (stored === null) {
			throw new AgentError("Studio can't reach the team's storage yet. Check its connection on Studio's Cloud page.");
		}
		const { createStorage } = await import('@/storage/client');
		const bytes = await createStorage(stored.connection).read(file.path);
		const name = file.path.split('/').at(-1);
		const savedTo = await saveAgentFile(new Blob([bytes]), 'path' in input ? input.path : undefined, name);
		const { downloadUrl: _url, downloadExpiresAt: _expires, downloadUnavailable: _why, ...rest } = file;
		return { ...rest, savedTo };
	},
	file_update: viaCloud('file_update'),
	file_delete: viaCloud('file_delete'),
};
