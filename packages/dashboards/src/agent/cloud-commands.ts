// oxlint-disable max-lines -- Every Cloud command's schema and description is kept together, like `./commands.ts`
// Agent commands for a Cloud team: its runs, files, Cloud robot projects, members, invites, storage, and connected
// agents. Cloud's hosted MCP server offers them (`cloud/convex/mcp.ts`), and so do Studio's own agent commands
// (`./commands.ts`), which run them in Cloud as the signed-in member, see the cloud-mcp spec. Only Zod and relative
// imports, since Convex bundles this too.
import * as z from 'zod';
import { type CommandDefinition, count, toolHints } from './schemas.ts';

/** Who can run a command, see the cloud-mcp spec's connections */
export type CloudAccess =
	/** Any connection */
	| 'any'
	/** An account's own connection, on a team or not */
	| 'account'
	/** An account's own connection outside a team */
	| 'noTeam'
	/** A member's own connection, or the team's */
	| 'team'
	/** A member's own connection */
	| 'member'
	/** An admin's own connection */
	| 'admin';

export type CloudCommand = CommandDefinition & {
	access: CloudAccess;
	/** Needs what end-to-end encryption hides from Cloud, so the hosted server doesn't offer it then */
	needsReadable?: true;
};

/** A Cloud command, typing `summary` from its input and output like `command()` */
function cloudCommand<Input extends z.ZodObject, Result extends z.ZodObject | undefined = undefined>(
	definition: CommandDefinition<Input, Result> & Omit<CloudCommand, keyof CommandDefinition>,
): CommandDefinition<Input, Result> & Omit<CloudCommand, keyof CommandDefinition> {
	return definition;
}

/**
 * A team secret, which Cloud must never receive, see the team-secret spec. Links have it in their fragment as
 * `#secret=<secret>`, and the bare form, `#<secret>`, is refused too.
 */
const teamSecretPattern = /(?:#|\bsecret=)[\w-]{43}(?![\w-])/u;

/** Whether a value holds a team secret anywhere, see `teamSecretPattern` */
export function holdsTeamSecret(value: unknown): boolean {
	if (typeof value === 'string') {
		return teamSecretPattern.test(value);
	}
	if (typeof value === 'object' && value !== null) {
		return Object.values(value).some((inner) => holdsTeamSecret(inner));
	}
	return false;
}

const onlyWhenAsked = 'Use it only when the user asked.';

// Runs and files

const runId = z.string().describe('The run, from `run_list`');
const fileId = z.string().describe('The file, from `run_get` or `file_list`');
const cursor = z.string().optional().describe("The previous page's `nextCursor`");
const videoFields = {
	camera: z.string().optional().describe('Which camera recorded the video, ex. `Stands`'),
	offset: z
		.number()
		.optional()
		.describe("Seconds, a moment in the video is the moment in the run's log plus the offset, ex. -3.42"),
	youtube: z.string().optional().describe("The video's YouTube link"),
};
const runDetails = {
	start: z.string().optional().describe('When the run started, with its UTC offset, ex. `2027-03-13T16:12:04-07:00`'),
	duration: z.number().optional().describe('Seconds'),
	event: z.string().optional().describe('Ex. `CAPH`'),
	match: z.string().optional().describe('Ex. `Q18`'),
	team: z.int().optional(),
	auto: z.boolean().optional(),
	teleop: z.boolean().optional(),
};
const runKind = z.enum(['qualification', 'elimination', 'practice', 'other']);
const nextCursor = z.string().nullable().describe('Pass it as `cursor` for the next page, `null` after the last page');

export const fileOutput = z.object({
	id: z.string(),
	kind: z.enum(['log', 'video']),
	path: z.string().optional().describe("Its path in the team's storage, left out for a YouTube video"),
	size: z.number().optional().describe('Bytes'),
	runId: z.string().optional().describe("Left out until a member's Studio puts it in a run"),
	...videoFields,
	missing: z.literal(true).optional().describe("The team's storage didn't have it when Studio last looked"),
});

export const downloadableFile = fileOutput.extend({
	downloadUrl: z.string().optional(),
	downloadExpiresAt: z.string().optional().describe('When `downloadUrl` stops working'),
	downloadUnavailable: z.string().optional().describe("Why there's no `downloadUrl`"),
});

const runOutput = z.object({
	id: z.string(),
	...runDetails,
	kind: runKind,
	missingDetails: z.literal(true).optional().describe("Its logs' details haven't been filled in"),
	files: z.array(fileOutput),
});

type RunOutput = z.output<typeof runOutput>;

/** A run's name in summaries, ex. `CAPH Q18` */
function runName(run: RunOutput): string {
	const name = [run.event, run.match].filter(Boolean).join(' ');
	return name === '' ? (run.start ?? 'the run') : name;
}

const fileName = (file: z.output<typeof fileOutput>) => file.path?.split('/').at(-1) ?? 'the YouTube video';

// Robot projects

const projectId = z.string().describe('The Cloud robot project, from `robot_list`');

const robotOutput = z.object({
	projectId: z.string(),
	folder: z.string().describe("The project's folder in the team's storage"),
	file: z.string().describe("The config's file name in the folder"),
	config: z.string(),
	models: z.array(z.object({ path: z.string(), size: z.number().describe('Bytes') })),
});

// Accounts and teams

const role = z.enum(['admin', 'member']);

const accountOutput = z.object({
	connection: z
		.enum(['account', 'team'])
		.describe('`account` acts as the signed-in account, `team` as the team itself, for everyone on it'),
	displayName: z
		.string()
		.nullable()
		.describe("The account's name others see, `null` without one or for a team connection"),
	team: z
		.object({
			id: z.string(),
			name: z.string(),
			role: role.optional().describe("The account's role, left out for a team connection"),
		})
		.nullable()
		.describe('`null` outside a team'),
});

function accountSummary({ connection, displayName, team }: z.output<typeof accountOutput>): string {
	if (connection === 'team') {
		return `Connected as ${team?.name ?? 'the team'}, for everyone on it.`;
	}
	const name = displayName === null ? 'an account without a display name' : `"${displayName}"`;
	return team === null
		? `Signed in as ${name}, who isn't on a team.`
		: `Signed in as ${name}, ${team.role === 'admin' ? 'an admin' : 'a member'} of ${team.name}.`;
}

export const teamOutput = z.object({
	id: z.string(),
	name: z.string(),
	defaultTeamNumber: z
		.int()
		.nullable()
		.describe("The FRC team number members' Studio connects to when their own robot setting is blank"),
	encrypted: z
		.boolean()
		.describe("Whether the team uses end-to-end encryption, which only a person can change in Studio's Cloud page"),
	memberCount: z.int(),
});

const memberId = z.string().describe('The member, from `member_list`');

const membersOutput = z.object({
	members: z.array(
		z.object({
			id: z.string(),
			displayName: z.string().nullable(),
			role,
			you: z.boolean().describe("Whether it's the signed-in account"),
		}),
	),
});

const memberName = (member: { displayName: string | null } | undefined) =>
	member?.displayName === null || member === undefined ? 'an unnamed member' : `"${member.displayName}"`;

const inviteOutput = z.object({
	link: z.string().nullable().describe('Anyone signed in to Cloud can join the team with it, `null` without one'),
});

// Storage connections, never with their secrets, see the cloud-mcp spec's storage

export const s3Providers = ['r2', 'b2', 'aws', 'gcs', 'other'] as const;

const root = z.string().describe("Folder everything is kept in, `''` for the bucket or login folder");

const s3Fields = {
	provider: z
		.enum(s3Providers)
		.describe('`r2` Cloudflare R2, `b2` Backblaze B2, `aws` Amazon S3, `gcs` Google Cloud Storage, or `other`'),
	endpoint: z
		.string()
		.describe(
			'Without the bucket, ex. `https://<account ID>.r2.cloudflarestorage.com`, `https://s3.us-west-004.backblazeb2.com`, `https://s3.us-east-1.amazonaws.com`, or `https://storage.googleapis.com`',
		),
	region: z.string().describe('Ex. `auto` for R2 and Google Cloud Storage, `us-east-1` for Amazon S3'),
	bucket: z.string(),
	accessKeyId: z.string(),
};

const sftpFields = {
	host: z.string(),
	port: z.int().min(1).max(65_535),
	username: z.string(),
};

const restriction = z.enum(['read-only', 'no-delete']).optional();

/** A storage connection with its secrets, see `studio/src/storage/connection.ts` */
export const storageConnection = z.discriminatedUnion('kind', [
	z.object({
		kind: z.literal('s3'),
		...s3Fields,
		restriction,
		secretAccessKey: z.string(),
		root: z.string().catch(''),
	}),
	z.object({
		kind: z.literal('sftp'),
		...sftpFields,
		restriction,
		password: z.string().optional(),
		privateKey: z.string().optional(),
		root: z.string().catch(''),
	}),
]);

export type StorageConnection = z.output<typeof storageConnection>;

/** A connection without its secrets, as `storage_get` returns it */
export function publicConnection(connection: StorageConnection) {
	if (connection.kind === 's3') {
		const { secretAccessKey: _secret, ...rest } = connection;
		return rest;
	}
	const { password: _password, privateKey, ...rest } = connection;
	return { ...rest, auth: privateKey === undefined ? ('password' as const) : ('privateKey' as const) };
}

/** `storage_update`'s changes merged into the team's connection, or why they don't make a whole one */
export function mergeConnection(
	current: StorageConnection | null,
	changes: z.output<(typeof cloudCommands)['storage_update']['input']>,
): { connection: StorageConnection } | { error: string } {
	const { kind = current?.kind, ...fields } = changes;
	if (kind === undefined) {
		return { error: "The team has no storage yet, so pass `kind` and the connection's fields." };
	}
	const option = storageConnection.options.find((schema) => schema.shape.kind.value === kind)!;
	const others = Object.entries(fields).flatMap(([key, value]) =>
		value !== undefined && !(key in option.shape) ? [key] : [],
	);
	if (others.length > 0) {
		return { error: `${kind === 's3' ? 'S3' : 'SFTP'} connections don't take ${others.join(', ')}.` };
	}
	const merged: Record<string, unknown> = { ...(current?.kind === kind ? current : { kind }) };
	// Preserve the team's access mode when an agent edits the connection.
	delete merged['restriction'];
	if (current?.restriction === 'read-only') {
		merged['restriction'] = 'read-only';
	}
	for (const [key, value] of Object.entries(fields)) {
		if (value !== undefined) {
			merged[key] = value;
		}
	}
	// One way to sign in to SFTP replaces the other
	if (fields.password !== undefined) {
		delete merged['privateKey'];
	} else if (fields.privateKey !== undefined) {
		delete merged['password'];
	}
	const parsed = storageConnection.safeParse(merged);
	if (!parsed.success) {
		const missing = parsed.error.issues.map((issue) => issue.path.join('.')).filter(Boolean);
		return { error: `The connection needs ${[...new Set(missing)].join(', ')}.` };
	}
	if (parsed.data.kind === 'sftp' && parsed.data.password === undefined && parsed.data.privateKey === undefined) {
		return { error: 'The SFTP connection needs a `password` or `privateKey`.' };
	}
	return { connection: parsed.data };
}

const storageOutput = z.object({
	connection: z
		.discriminatedUnion('kind', [
			z.object({ kind: z.literal('s3'), ...s3Fields, root }),
			z.object({
				kind: z.literal('sftp'),
				...sftpFields,
				root,
				auth: z.enum(['password', 'privateKey']).describe('How it signs in'),
			}),
		])
		.nullable()
		.describe("`null` when the team has no storage, or Cloud can't read it, see `encrypted`"),
	encrypted: z
		.literal(true)
		.optional()
		.describe('The team uses end-to-end encryption, so only Studio can read or change the connection'),
});

function storageSummary({ connection, encrypted }: z.output<typeof storageOutput>): string {
	if (encrypted) {
		return "The team's storage connection is encrypted, so only Studio can read or change it.";
	}
	if (connection === null) {
		return "The team hasn't connected its storage.";
	}
	return connection.kind === 's3'
		? `The team's storage is the ${connection.bucket} bucket at ${connection.endpoint}.`
		: `The team's storage is the SFTP server at ${connection.host}.`;
}

/**
 * The commands, named `<resource>_<action>`. When adding, renaming, or removing one, update
 * `docs/src/content/docs/reference/ai-agent-commands.md`.
 */
export const cloudCommands = {
	account_get: cloudCommand({
		title: 'Get account details',
		description:
			'Get who you act as: the signed-in account and its display name, or the team for a team connection, and the team with your role.',
		input: z.strictObject({}),
		output: accountOutput,
		summary: accountSummary,
		access: 'any',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	account_update: cloudCommand({
		title: 'Change display name',
		description: "Change the account's display name, which other members see.",
		input: z.strictObject({
			displayName: z.string().trim().min(1).max(80).describe('The name other team members will see'),
		}),
		output: accountOutput,
		summary: ({ displayName }) => `Changed your display name to "${displayName ?? ''}".`,
		access: 'account',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
	}),

	team_get: cloudCommand({
		title: 'Get team details',
		description:
			'Get the team: its name, default team number, whether it uses end-to-end encryption, and how many members it has.',
		input: z.strictObject({}),
		output: teamOutput,
		summary: ({ name, memberCount, encrypted }) =>
			`${name} has ${count(memberCount, 'member')}${encrypted ? ' and uses end-to-end encryption' : ''}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	team_create: cloudCommand({
		title: 'Create team',
		description: 'Create a team with the signed-in account as its admin. An account can only be on one team.',
		input: z.strictObject({ name: z.string().trim().min(1).describe("The team's name, ex. `Team 581`") }),
		output: teamOutput,
		summary: ({ name }) => `Created ${name}, with you as its admin.`,
		access: 'noTeam',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
	}),
	team_update: cloudCommand({
		title: 'Change team number',
		description: `Change the team's default team number. ${onlyWhenAsked}`,
		input: z.strictObject({
			defaultTeamNumber: z
				.int()
				.min(1)
				.max(25_599)
				.nullable()
				.describe(
					"The FRC team number members' Studio connects to when their own robot setting is blank. `null` clears it.",
				),
		}),
		output: teamOutput,
		summary: ({ defaultTeamNumber }) =>
			defaultTeamNumber === null
				? 'Cleared the default team number.'
				: `Set the default team number to ${defaultTeamNumber}.`,
		access: 'admin',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
	}),

	member_list: cloudCommand({
		title: 'List team members',
		description: "List the team's members: each one's ID, display name, and role.",
		input: z.strictObject({}),
		output: membersOutput,
		summary: ({ members }) =>
			`The team has ${count(members.length, 'member')}, ${count(members.filter((member) => member.role === 'admin').length, 'admin')}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	member_create: cloudCommand({
		title: 'Join team',
		description:
			"Join a team with an invite link. Leave out the part after `#`, it's the team secret, which agents never send to Cloud. Tell the user to open the whole link in Studio so their device gets it too.",
		input: z.strictObject({
			invite: z
				.string()
				.min(1)
				.regex(/^[^#]*$/u)
				.describe('The invite link up to its `#`, ex. `https://doglog.studio/cloud?invite=…`, or its `invite` code'),
		}),
		output: teamOutput,
		summary: ({ name }) => `Joined ${name}.`,
		access: 'noTeam',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
	}),
	member_update: cloudCommand({
		title: 'Change member role',
		description: `Make a member an admin, or stop them being one. A team needs another admin before one steps down. ${onlyWhenAsked}`,
		input: z.strictObject({ memberId, role: role.describe("The member's new team role") }),
		output: membersOutput,
		summary: ({ members }, input) =>
			`${memberName(members.find((member) => member.id === input.memberId))} is now ${input.role === 'admin' ? 'an admin' : 'a member without admin rights'}.`,
		access: 'admin',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
	}),
	member_delete: cloudCommand({
		title: 'Remove team member',
		description: `Remove a member from the team, or leave it when the member is you. Their own agents lose access to the team. An admin needs another admin before leaving, and the last member can't leave. ${onlyWhenAsked}`,
		input: z.strictObject({
			memberId,
			disconnectAgents: z.boolean().optional().describe('Also disconnect the agents they connected for the whole team'),
		}),
		output: z.object({ left: z.boolean().describe('Whether you left the team') }),
		summary: ({ left }) => (left ? 'Left the team.' : 'Removed the member from the team.'),
		access: 'member',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
	}),

	invite_get: cloudCommand({
		title: 'Get invite link',
		description: 'Get your invite link to the team, if you made one. Each admin has their own.',
		input: z.strictObject({}),
		output: inviteOutput,
		summary: ({ link }) => (link === null ? "You haven't made an invite link." : 'Got your invite link.'),
		access: 'admin',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		needsReadable: true,
	}),
	invite_create: cloudCommand({
		title: 'Create invite link',
		description:
			'Make your invite link to the team, or get the one you have. Anyone signed in to Cloud can join with it, so share it only with the user.',
		input: z.strictObject({}),
		output: inviteOutput.extend({ link: z.string() }),
		summary: () => 'Made your invite link.',
		access: 'admin',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
		needsReadable: true,
	}),
	invite_delete: cloudCommand({
		title: 'Revoke invite link',
		description: `Revoke your invite link, so nobody can join with it. ${onlyWhenAsked}`,
		input: z.strictObject({}),
		summary: () => 'Revoked your invite link.',
		access: 'admin',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
	}),

	storage_get: cloudCommand({
		title: 'Get storage connection',
		description:
			"Get the team's storage connection, where its logs and videos are: an S3-compatible bucket or an SFTP server. Never returns its secret key, password, or private key.",
		input: z.strictObject({}),
		output: storageOutput,
		summary: storageSummary,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	storage_update: cloudCommand({
		title: 'Update storage connection',
		description: `Connect the team's storage, or change its connection. Changes merge into the current connection, so changing the bucket or root folder doesn't need the secret again, but connecting another kind of storage needs all of its fields. Every member's Studio starts using it. ${onlyWhenAsked}`,
		input: z.strictObject({
			kind: z.enum(['s3', 'sftp']).optional().describe('Left out, the current kind'),
			provider: s3Fields.provider.optional(),
			endpoint: s3Fields.endpoint.optional(),
			region: s3Fields.region.optional(),
			bucket: s3Fields.bucket.optional().describe('S3 bucket name'),
			accessKeyId: s3Fields.accessKeyId.optional().describe('S3 access key ID'),
			secretAccessKey: z.string().optional().describe('S3 secret key paired with `accessKeyId`'),
			host: sftpFields.host.optional().describe('SFTP server hostname or IP address'),
			port: sftpFields.port.optional().describe('SFTP server port, usually 22'),
			username: sftpFields.username.optional().describe('SFTP login name'),
			password: z.string().optional().describe('For SFTP, instead of `privateKey`'),
			privateKey: z.string().optional().describe('For SFTP, an OpenSSH or PEM private key, instead of `password`'),
			root: root.optional(),
		}),
		output: storageOutput.extend({
			warning: z.string().optional().describe('Ex. that the connection was saved without checking it'),
		}),
		summary: ({ connection, warning }) => {
			const connected =
				connection?.kind === 'sftp'
					? `Connected the SFTP server at ${connection.host}.`
					: `Connected the ${connection?.bucket ?? ''} bucket.`;
			return warning === undefined ? connected : `${connected} ${warning}`;
		},
		access: 'admin',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
	}),
	storage_delete: cloudCommand({
		title: 'Disconnect storage',
		description: `Disconnect the team's storage. Nothing in the storage or the team's runs changes, but members' Studio stops reaching it. ${onlyWhenAsked}`,
		input: z.strictObject({}),
		summary: () => "Disconnected the team's storage.",
		access: 'admin',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
	}),

	run_list: cloudCommand({
		title: 'List runs',
		description:
			"List the team's runs, newest first: each run's ID, details (start, duration, event, match, team, whether it has auto and teleop), kind of match, and files. With `search`, the runs with a file whose path matches it, ex. `CAPH Q18`. Otherwise a page at a time, pass `nextCursor` as `cursor` for the next page. A page can hold fewer runs than `limit` once filtered.",
		input: z.strictObject({
			search: z.string().min(1).optional().describe("Words in a file's path, ex. an event, match, or date"),
			event: z.string().optional().describe('Only runs at this event, ex. `CAPH`'),
			kind: runKind.optional().describe('Only runs with this match type'),
			withVideo: z.boolean().optional().describe('Only runs with a video, or without one'),
			missingFiles: z.boolean().optional().describe("Only runs with files storage didn't have, or without"),
			missingDetails: z.boolean().optional().describe("Only runs whose logs' details haven't been filled in"),
			cursor,
			limit: z
				.int()
				.min(1)
				.max(200)
				.default(50)
				.describe('Maximum runs per page before filtering. Ignored with `search`.'),
		}),
		output: z.object({ runs: z.array(runOutput), nextCursor }),
		summary: ({ runs, nextCursor: next }) =>
			`Found ${count(runs.length, 'run')}${next === null ? '' : ', with more on the next page'}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	run_get: cloudCommand({
		title: 'Get run details',
		description: 'Get a run with its details and files.',
		input: z.strictObject({ runId }),
		output: runOutput,
		summary: (run) => `${runName(run)} has ${count(run.files.length, 'file')}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	run_update: cloudCommand({
		title: 'Update run details',
		description:
			"Change a run's details, the same ones Studio works out from its logs. Returns the run like `run_get`.",
		input: z.strictObject({
			runId,
			details: z.strictObject(runDetails).describe('Fields to change. Omitted fields keep their current values.'),
		}),
		output: runOutput,
		summary: (run) => `Updated ${runName(run)}.`,
		access: 'team',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
	}),
	run_delete: cloudCommand({
		title: 'Remove run from Cloud',
		description: `Remove a run and its files from Cloud. It doesn't delete anything from the team's storage. ${onlyWhenAsked}`,
		input: z.strictObject({ runId }),
		summary: () => 'Removed the run from Cloud.',
		access: 'team',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
	}),
	file_list: cloudCommand({
		title: 'List logs and videos',
		description: "List the team's logs and videos in path order, a page at a time. Get a file's run with `run_get`.",
		input: z.strictObject({ cursor, limit: z.int().min(1).max(500).default(100).describe('Maximum files per page') }),
		output: z.object({ files: z.array(fileOutput), nextCursor }),
		summary: ({ files, nextCursor: next }) =>
			`Found ${count(files.length, 'file')}${next === null ? '' : ', with more on the next page'}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
	}),
	file_get: cloudCommand({
		title: 'Get log or video',
		description: `Get a log or video, with a link that downloads it from the team's storage for an hour (\`downloadUrl\`), or why there isn't one (\`downloadUnavailable\`). Read a downloaded log with wpilog-parser.`,
		input: z.strictObject({ fileId }),
		output: downloadableFile,
		summary: (file) =>
			file.downloadUrl === undefined
				? `Got ${fileName(file)}, without a download link: ${file.downloadUnavailable ?? ''}`
				: `Got ${fileName(file)}, with a download link that works for an hour.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: true }),
	}),
	file_update: cloudCommand({
		title: 'Update file details',
		description: "Change a video's camera, sync offset, or YouTube link, or move a file to another run.",
		input: z.strictObject({
			fileId,
			...videoFields,
			runId: z.string().optional().describe('The run to move the file to, from `run_list`'),
		}),
		output: fileOutput,
		summary: (file) => `Updated ${fileName(file)}.`,
		access: 'team',
		annotations: toolHints('edit', { idempotent: true, openWorld: false }),
	}),
	file_delete: cloudCommand({
		title: 'Remove file from Cloud',
		description: `Remove a log or video from Cloud. It stays in the team's storage, where Studio may find it again. ${onlyWhenAsked}`,
		input: z.strictObject({ fileId }),
		summary: () => 'Removed the file from Cloud.',
		access: 'team',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
	}),

	robot_list: cloudCommand({
		title: 'List robot projects',
		description:
			"List the team's Cloud robot projects: each one's ID, the names of its robots, its folder in the team's storage, and how many models it has.",
		input: z.strictObject({}),
		output: z.object({
			projects: z.array(
				z.object({
					projectId: z.string(),
					robots: z.array(z.string()).describe("Its robots' names"),
					folder: z.string().describe("The project's folder in the team's storage"),
					models: z.int().describe('How many models it has'),
				}),
			),
		}),
		summary: ({ projects }) => `Found ${count(projects.length, 'Cloud robot project')}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		needsReadable: true,
	}),
	robot_get: cloudCommand({
		title: 'Get robot project',
		description:
			"Get a Cloud robot project: its config as written, comments included, and its models' paths in the project's folder.",
		input: z.strictObject({ projectId }),
		output: robotOutput,
		summary: ({ folder, models }) => `Read the project in ${folder}, with ${count(models.length, 'model')}.`,
		access: 'team',
		annotations: toolHints('read', { idempotent: true, openWorld: false }),
		needsReadable: true,
	}),
	robot_update: cloudCommand({
		title: 'Update robot project',
		description:
			"Replace a Cloud robot project's config, which every member's Studio then draws its robots with. It must be a valid project, and its robots' names can't be used by another Cloud project. You can't add models, they can only reference ones the project already has.",
		input: z.strictObject({ projectId, config: z.string().min(1).describe('The whole config, as JSON or JSONC') }),
		output: robotOutput,
		summary: ({ folder }) => `Saved the config of the project in ${folder}.`,
		access: 'team',
		annotations: toolHints('edit', { idempotent: false, openWorld: false }),
		needsReadable: true,
	}),
	robot_delete: cloudCommand({
		title: 'Remove robot project',
		description: `Remove a Cloud robot project from Cloud, so members' Studios forget it. Its models stay in the team's storage. ${onlyWhenAsked}`,
		input: z.strictObject({ projectId }),
		summary: () => 'Removed the robot project from Cloud.',
		access: 'team',
		annotations: toolHints('destructive', { idempotent: true, openWorld: false }),
		needsReadable: true,
	}),
};

export type CloudCommandName = keyof typeof cloudCommands;
