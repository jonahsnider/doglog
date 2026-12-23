import { AnimatePresence } from 'motion/react';
// oxlint-disable max-lines -- The connection form's fields for each kind of storage are kept together
// The team's storage connection on the Cloud page, see the log-storage spec's team storage connection
import { iosCloud } from '@/embed/mode';
import { Icon } from '@astryxdesign/core/Icon';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { Code } from '@astryxdesign/core/Code';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Dialog, DialogHeader } from '@/components/dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { EmptyState } from '@astryxdesign/core/EmptyState';
import { FormLayout } from '@astryxdesign/core/FormLayout';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack, Layout, LayoutContent, LayoutFooter, LayoutHeader, VStack } from '@astryxdesign/core/Layout';
import { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Step, Stepper } from '@astryxdesign/core/Stepper';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { saveFileAs } from '@/data/export-live';
import { groupBy } from '@/lib/group-by';
import CircleXIcon from 'lucide-react/icons/circle-x';
import { type SubmitEvent, useState } from 'react';
import { ConfirmCloudDialog } from '@/cloud/confirm-cloud-action';
import { NeedsSecret } from '@/cloud/add-device';
import { type TeamCodec, teamCodecStore } from '@/cloud/team-secret';
import { UtilityPageSection } from '@/components/utility-page';
import { DownloadButton } from '@/desktop/download-button';
import { bucketSetup } from '@/storage/bucket-setup';
import { type CheckProblem, type CheckResult, type CheckStep, checkConnection } from '@/storage/check';
import {
	type S3Provider,
	type StorageConnection,
	type StoredConnection,
	connectionKind,
	encodeConnection,
	presetEndpoint,
	reachableFromWeb,
	s3Presets,
} from '@/storage/connection';
import { s3Providers } from '@doglog/dashboards/agent/cloud-commands';
import { ProviderIcon } from '@/storage/provider-icon';
import { storageDialogStore, useTeamStorage } from '@/storage/team-storage';
import { type CloudRuns, type ListedFile, useCloudRuns } from '@/storage/cloud-runs';
import { api } from '../../../cloud/convex/_generated/api.js';

type Kind = S3Provider | 'sftp';
const kinds: readonly Kind[] = [...s3Providers, 'sftp'];

const sectionDescription =
	'Choose where your team stores logs and match videos. You can connect with read-only access.';

const kindLabel = (kind: Kind) => (kind === 'sftp' ? 'SFTP' : s3Presets[kind].label);

/** What each kind of storage asks for, so admins know what to have ready before choosing it */
const kindNeeds: Record<Kind, string> = {
	r2: 'An account ID and R2 API token',
	b2: 'A region and application key',
	aws: 'A region and IAM access key',
	gcs: 'An HMAC key',
	other: 'Any server with an S3 API, like a NAS',
	sftp: 'A server you log in to over SSH',
};

/**
 * Each provider's names for its key, the format it comes in, and where it's made, since providers call it different
 * things, ex. Google Cloud's access ID
 */
const s3Keys: Record<
	S3Provider,
	{ id: string; secret: string; idExample?: string; secretExample?: string; where?: string }
> = {
	r2: {
		id: 'Access key ID',
		secret: 'Secret access key',
		idExample: 'e2a6e9f8c4b1d7a3f0e5c9b8a7d6f4e3',
		secretExample: '9b0c4d2e7f1a8b3c6d5e4f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c',
		where: 'Create an API token in R2’s Manage API tokens',
	},
	b2: {
		id: 'Key ID',
		secret: 'Application key',
		idExample: '004a1b2c3d4e5f60000000001',
		secretExample: 'K004aBcDeFgHiJkLmNoPqRsTuVwXyZ0',
		where: 'Create an application key in Backblaze’s Application Keys',
	},
	aws: {
		id: 'Access key ID',
		secret: 'Secret access key',
		idExample: 'AKIAIOSFODNN7EXAMPLE',
		secretExample: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
		where: 'Create an access key in an IAM user’s Security credentials',
	},
	gcs: {
		id: 'Access ID',
		secret: 'Secret',
		idExample: 'GOOG1ETS7C7FUP3AIRVJTE2BCDKINBTES3HC2GY5CBFJDCQ2SYHV6A6XXVTJFSA',
		secretExample: 'bGoa+V7g/yqDXvKRqq+JTFn4uQZbPiQJo4pf9RzJ',
		where: 'Create an HMAC key for a service account in Cloud Storage’s Settings, under Interoperability',
	},
	other: { id: 'Access key ID', secret: 'Secret access key' },
};

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' });

const stepNames: Record<CheckStep, string> = {
	list: 'list files',
	write: 'write a test file',
	read: 'read the test file',
	delete: 'delete the test file',
};

/** The check's steps as the dialog shows them, then saving */
const progressSteps: readonly { step: CheckStep | 'save'; label: string }[] = [
	{ step: 'list', label: 'List files' },
	{ step: 'write', label: 'Write a test file' },
	{ step: 'read', label: 'Read it back' },
	{ step: 'delete', label: 'Delete it' },
	{ step: 'save', label: 'Save for the team' },
];
const readOnlySteps = progressSteps.filter(({ step }) => step === 'list' || step === 'save');

interface Draft {
	readOnly: boolean;
	kind: Kind;
	/** R2's account ID, B2's or Amazon's region, or another provider's endpoint */
	preset: string;
	bucket: string;
	accessKeyId: string;
	secretAccessKey: string;
	host: string;
	port: number;
	username: string;
	password: string;
	privateKey: string;
	root: string;
}

function draftFrom(connection: StorageConnection | undefined): Draft {
	const blank: Draft = {
		readOnly: connection?.restriction === 'read-only',
		kind: 'r2',
		preset: '',
		bucket: '',
		accessKeyId: '',
		secretAccessKey: '',
		host: '',
		port: 22,
		username: '',
		password: '',
		privateKey: '',
		root: '',
	};
	if (!connection) {
		return blank;
	}
	// Credentials are never shown again, so replacing them starts with the rest filled in
	if (connection.kind === 'sftp') {
		return { ...blank, kind: 'sftp', host: connection.host, port: connection.port, root: connection.root };
	}
	let preset = connection.endpoint;
	if (connection.provider === 'r2') {
		preset = /^https:\/\/([^.]+)\.r2\.cloudflarestorage\.com/u.exec(connection.endpoint)?.[1] ?? '';
	} else if (connection.provider === 'b2' || connection.provider === 'aws') {
		preset = connection.region;
	}
	return { ...blank, kind: connection.provider, preset, bucket: connection.bucket, root: connection.root };
}

function connectionFrom(draft: Draft): StorageConnection {
	const restriction = draft.readOnly ? 'read-only' : undefined;
	const root = draft.root.trim().replaceAll(/^\/+|\/+$/gu, '');
	if (draft.kind === 'sftp') {
		return {
			kind: 'sftp',
			restriction,
			host: draft.host.trim(),
			port: draft.port,
			username: draft.username.trim(),
			password: draft.password === '' ? undefined : draft.password,
			privateKey: draft.privateKey.trim() === '' ? undefined : draft.privateKey,
			root,
		};
	}
	return {
		kind: 's3',
		restriction,
		provider: draft.kind,
		...presetEndpoint(draft.kind, draft.preset),
		bucket: draft.bucket.trim(),
		accessKeyId: draft.accessKeyId.trim(),
		secretAccessKey: draft.secretAccessKey.trim(),
		root,
	};
}

/** The fields the kind of storage needs that are blank, by their labels */
function missingFields(draft: Draft): string[] {
	let fields: (readonly [label: string, value: string])[];
	if (draft.kind === 'sftp') {
		fields = [
			['Host', draft.host],
			['Username', draft.username],
			['Password or private key', draft.password === '' ? draft.privateKey : draft.password],
		];
	} else {
		const keys = s3Keys[draft.kind];
		const [presetLabel = ''] = s3Presets[draft.kind].endpointHint.split(', ex. ');
		fields = [
			...(presetLabel === '' ? [] : [[presetLabel, draft.preset] as const]),
			['Bucket', draft.bucket],
			[keys.id, draft.accessKeyId],
			[keys.secret, draft.secretAccessKey],
		];
	}
	return fields
		.filter(([, value]) => value.trim() === '')
		.map(([label]) => label.charAt(0).toLowerCase() + label.slice(1));
}

/** A saved connection's fields as the form labels them, without its secret, password, or private key */
function savedFields(connection: StorageConnection): (readonly [label: string, value: string, isCode?: boolean])[] {
	const root = connection.root === '' ? [] : [['Root folder', connection.root] as const];
	if (connection.kind === 'sftp') {
		return [
			['Host', connection.host],
			['Port', String(connection.port)],
			['Username', connection.username],
			['Signs in with', connection.privateKey === undefined ? 'Password' : 'Private key'],
			...root,
		];
	}
	const [presetLabel = ''] = s3Presets[connection.provider].endpointHint.split(', ex. ');
	return [
		...(presetLabel === '' ? [] : [[presetLabel, draftFrom(connection).preset] as const]),
		['Bucket', connection.bucket],
		[s3Keys[connection.provider].id, connection.accessKeyId, true],
		...root,
	];
}

/** Submits the details, naming any blank fields while it's disabled */
function CheckButton({ draft, isUnlocked }: { draft: Draft; isUnlocked: boolean }) {
	const missing = missingFields(draft);
	return (
		<Button
			type="submit"
			label="Check and save"
			variant="primary"
			// The secret's banner explains itself, so the tooltip only names the blank fields
			tooltip={missing.length > 0 ? `Fill in the ${listFormat.format(missing)}` : undefined}
			isDisabled={missing.length > 0 || !isUnlocked}
		/>
	);
}

// The fields hold an API key, not a login, and 1Password's menu for them takes focus from the field as it's clicked
const noPasswordManager = { 'data-1p-ignore': true };

type FieldsProps = { draft: Draft; update: (changes: Partial<Draft>) => void };

function SftpFields({ draft, update }: FieldsProps) {
	return (
		<>
			<HStack gap={2} wrap="wrap">
				<TextInput
					{...noPasswordManager}
					label="Host"
					value={draft.host}
					placeholder="nas.local"
					hasSpellCheck={false}
					onChange={(host) => update({ host })}
				/>
				<NumberInput
					label="Port"
					value={draft.port}
					min={1}
					max={65_535}
					isIntegerOnly
					width={120}
					onChange={(port) => update({ port })}
				/>
			</HStack>
			<TextInput
				{...noPasswordManager}
				label="Username"
				placeholder="doglog"
				value={draft.username}
				autoComplete="off"
				hasSpellCheck={false}
				onChange={(username) => update({ username })}
			/>
			<TextInput
				{...noPasswordManager}
				label="Password"
				type="password"
				description="Or the private key's passphrase"
				value={draft.password}
				autoComplete="off"
				isOptional
				onChange={(password) => update({ password })}
			/>
			<TextArea
				{...noPasswordManager}
				label="Private key"
				description="An OpenSSH or PEM private key, used instead of a password"
				value={draft.privateKey}
				rows={3}
				isOptional
				onChange={(privateKey) => update({ privateKey })}
			/>
		</>
	);
}

function BucketSetup({
	provider,
	bucket,
	preset,
}: Pick<Draft, 'bucket' | 'preset'> & { provider: Exclude<S3Provider, 'other'> }) {
	const steps = bucketSetup(provider, bucket, preset);
	const fields = provider === 'b2' || provider === 'aws' ? ' and region' : '';
	return (
		<Collapsible
			defaultIsOpen={false}
			chevronPosition="start"
			trigger={
				<Text as="span" type="label">
					Create a new bucket
				</Text>
			}
		>
			<VStack gap={2}>
				{steps === undefined ? (
					<Text color="secondary">Enter an unused bucket name{fields} above to get the setup steps.</Text>
				) : (
					<>
						<Text color="secondary">Run the commands in Bash or Zsh.</Text>
						<ol {...stylex.props(styles.setupSteps)}>
							{steps.map(({ title, description, command }) => (
								<li key={title}>
									<VStack gap={1}>
										<Text type="label">{title}</Text>
										<Text color="secondary">{description}</Text>
										{command !== undefined && (
											<CodeBlock code={command} size="sm" width="100%" isWrapped hasCopyButton />
										)}
									</VStack>
								</li>
							))}
						</ol>
					</>
				)}
			</VStack>
		</Collapsible>
	);
}

function S3Fields({ draft, update, provider, showSetup }: FieldsProps & { provider: S3Provider; showSetup: boolean }) {
	const hint = s3Presets[provider].endpointHint;
	const [label = '', example] = hint.split(', ex. ');
	const keys = s3Keys[provider];
	return (
		<>
			{hint !== '' && (
				<TextInput
					{...noPasswordManager}
					label={label}
					placeholder={example}
					value={draft.preset}
					hasSpellCheck={false}
					onChange={(preset) => update({ preset })}
				/>
			)}
			<TextInput
				{...noPasswordManager}
				label="Bucket"
				placeholder="team-logs"
				value={draft.bucket}
				hasSpellCheck={false}
				onChange={(bucket) => update({ bucket })}
			/>
			{showSetup && provider !== 'other' && (
				<BucketSetup provider={provider} bucket={draft.bucket} preset={draft.preset} />
			)}
			<TextInput
				{...noPasswordManager}
				label={keys.id}
				description={keys.where}
				placeholder={keys.idExample}
				value={draft.accessKeyId}
				autoComplete="off"
				hasSpellCheck={false}
				onChange={(accessKeyId) => update({ accessKeyId })}
			/>
			<TextInput
				{...noPasswordManager}
				label={keys.secret}
				type="password"
				placeholder={keys.secretExample}
				value={draft.secretAccessKey}
				autoComplete="off"
				onChange={(secretAccessKey) => update({ secretAccessKey })}
			/>
		</>
	);
}

/** Why a step went wrong and what to do, with the rule to add for CORS and the error itself */
function CheckProblemDetails({ problem }: { problem: CheckProblem }) {
	return (
		<VStack gap={2}>
			<Text>{problem.hint}</Text>
			{problem.fix.map(({ code, language }) => (
				<CodeBlock
					key={code}
					code={code}
					language={language}
					width="100%"
					isWrapped
					hasLanguageLabel={language !== undefined}
					hasCopyButton
				/>
			))}
			<CodeBlock code={problem.message} size="sm" width="100%" isWrapped maxHeight={200} hasLanguageLabel={false} />
		</VStack>
	);
}

/** Save a connection, encrypted with the team secret with end-to-end encryption, returns why saving failed */
async function encodeForSave(
	codec: TeamCodec,
	connection: StorageConnection,
	save: (args: { epoch: number; stored: StoredConnection }) => Promise<unknown>,
): Promise<string | undefined> {
	try {
		await save({ epoch: codec.epoch, stored: await encodeConnection(codec, connection) });
		return undefined;
	} catch (cause) {
		return cause instanceof Error ? cause.message : String(cause);
	}
}

/** How the check is going, see the log-storage spec's check a connection */
type Run =
	| { state: 'running'; step: CheckStep | 'save' }
	| { state: 'failed'; saving?: boolean; error?: string; result: Exclude<CheckResult, { ok: true }> }
	| { state: 'save-failed'; error: string }
	| { state: 'done'; result: CheckResult };

function isRunning(run: Run) {
	return run.state === 'running' || (run.state === 'failed' && run.saving === true);
}

function CheckProgress({ run, readOnly }: { run: Run; readOnly: boolean }) {
	const steps = readOnly ? readOnlySteps : progressSteps;
	const current = run.state === 'running' ? run.step : run.state === 'failed' ? run.result.step : 'save';
	const active = run.state === 'done' ? steps.length : steps.findIndex(({ step }) => step === current);
	const failed = run.state === 'failed' || run.state === 'save-failed';
	const indicator = (index: number) => {
		if (index !== active) {
			return 'auto';
		}
		// The error color is close to the theme's accent, so the icon is what marks the failed step
		return failed ? <Icon icon={CircleXIcon} size="sm" /> : <Spinner size="sm" />;
	};
	return (
		<Stepper activeStep={active} orientation="vertical" density="compact" label="Connection check">
			{steps.map(({ step, label }, index) => (
				<Step
					key={step}
					step={index}
					label={label}
					status={failed && index === active ? 'error' : undefined}
					indicator={indicator(index)}
				/>
			))}
		</Stepper>
	);
}

const accessLabels = {
	'read-only': 'Read-only',
	'no-delete': 'Read and upload',
};

function SavedConnection({ result, readOnly }: { result: CheckResult; readOnly: boolean }) {
	const unverified = !result.ok && !result.restriction;
	const title = unverified
		? `Connection saved. Studio couldn’t ${stepNames[result.step]}.`
		: readOnly || (!result.ok && result.restriction === 'read-only')
			? 'Read-only storage connected'
			: 'Storage connected';
	return (
		<Banner
			status={unverified || result.cors ? 'warning' : 'success'}
			title={title}
			description={result.cors && <CheckProblemDetails problem={result.cors} />}
		/>
	);
}

function CheckOutcome({ run, readOnly }: { run: Run; readOnly: boolean }) {
	return (
		<VStack gap={4}>
			{(run.state !== 'done' || run.result.ok) && !(run.state === 'failed' && run.result.restriction) && (
				<CheckProgress run={run} readOnly={readOnly} />
			)}
			{run.state === 'failed' &&
				(run.result.restriction ? (
					<Banner status="info" title={accessLabels[run.result.restriction]} description={run.result.hint} />
				) : (
					<Banner
						status="warning"
						role="alert"
						title={`Couldn’t ${stepNames[run.result.step]}`}
						description={<CheckProblemDetails problem={run.result} />}
					/>
				))}
			{'error' in run && (
				<Banner status="error" role="alert" title="Couldn’t save the connection" description={run.error} />
			)}
			{run.state === 'done' && <SavedConnection result={run.result} readOnly={readOnly} />}
		</VStack>
	);
}

/** One card per kind of storage, with its logo and what it asks for */
function ProviderPicker({ onPick }: { onPick: (kind: Kind) => void }) {
	return (
		<Grid columns={{ minWidth: 220 }} gap={2}>
			{kinds.map((kind) => (
				<ClickableCard key={kind} label={kindLabel(kind)} padding={3} onClick={() => onPick(kind)}>
					<HStack gap={3} vAlign="center">
						<ProviderIcon kind={kind} size="lg" />
						<VStack gap={0.5}>
							<Text type="label">{kindLabel(kind)}</Text>
							<Text type="supporting" color="secondary">
								{kindNeeds[kind]}
							</Text>
						</VStack>
					</HStack>
				</ClickableCard>
			))}
		</Grid>
	);
}

function ConnectionFields({ draft, update, showSetup }: FieldsProps & { showSetup: boolean }) {
	const codec = useSelector(teamCodecStore);
	// The web app can't open SSH connections, so SFTP is listed but explained instead of set up
	if (draft.kind === 'sftp' && !STUDIO_NATIVE && !iosCloud) {
		return (
			<EmptyState
				icon={<ProviderIcon kind="sftp" size="lg" />}
				title="SFTP needs the desktop app"
				description="Browsers can’t open SSH connections, so set up SFTP and use it from the DogLog Studio desktop app."
				actions={<DownloadButton />}
			/>
		);
	}
	const connection = connectionFrom(draft);
	const webCantReach = !STUDIO_NATIVE && !iosCloud && draft.preset.trim() !== '' && !reachableFromWeb(connection);
	return (
		<FormLayout>
			<CheckboxInput
				label="Use read-only access"
				value={draft.readOnly}
				onChange={(readOnly) => update({ readOnly })}
				description="Studio only lists and reads files. For the same protection outside Studio, use read-only credentials."
			/>
			{typeof codec === 'object' && (
				<Text type="supporting" color="secondary">
					{codec.encrypted
						? 'End-to-end encryption keeps your credentials private from DogLog Cloud.'
						: 'DogLog Cloud can read these credentials. To keep them private, enable end-to-end encryption before connecting.'}{' '}
					Cloud stores run details and file paths. Use credentials limited to the files you want to share.
				</Text>
			)}
			{draft.kind === 'sftp' ? (
				<SftpFields draft={draft} update={update} />
			) : (
				<S3Fields draft={draft} update={update} provider={draft.kind} showSetup={showSetup} />
			)}
			<TextInput
				{...noPasswordManager}
				label="Root folder"
				description={draft.kind === 'sftp' ? 'Blank for the login folder' : 'Blank for the whole bucket'}
				placeholder="doglog"
				value={draft.root}
				isOptional
				hasSpellCheck={false}
				onChange={(root) => update({ root })}
			/>
			{webCantReach && (
				<Banner
					status="warning"
					title="Only the desktop app can reach this storage"
					description="Browsers can’t reach local network or http:// addresses, so members will need the desktop app."
				/>
			)}
		</FormLayout>
	);
}

const pages = ['Provider', 'Details', 'Check'] as const;

/**
 * A setup closed before it finished, so reopening it continues there. Kept in memory and never on disk, since it can
 * hold a secret key or password, so it's gone once Studio reloads.
 */
const pausedSetup = createAtom<{ key: string; draft: Draft; page: number } | undefined>(undefined);

function CheckActions({
	run,
	isUnlocked,
	checkAndSave,
}: {
	run: Run;
	isUnlocked: boolean;
	checkAndSave: (override?: CheckResult) => Promise<void>;
}) {
	const limited = run.state === 'failed' && run.result.restriction !== undefined;
	const running = isRunning(run);
	return (
		<>
			<Button
				label="Check again"
				variant={limited ? 'ghost' : 'primary'}
				isDisabled={running}
				isLoading={run.state === 'running'}
				onClick={() => void checkAndSave()}
			/>
			{run.state === 'failed' && (
				<Button
					label={run.result.restriction === 'read-only' ? 'Connect read-only' : limited ? 'Connect' : 'Save anyway'}
					variant={limited ? 'primary' : 'secondary'}
					isDisabled={!isUnlocked}
					isLoading={run.saving}
					onClick={() => void checkAndSave(run.result)}
				/>
			)}
		</>
	);
}

function ConnectionDialog({
	teamId,
	initial,
	onClose,
}: {
	teamId: string;
	initial: StorageConnection | undefined;
	onClose: () => void;
}) {
	const save = useMutation(api.storage.save);
	const codec = useSelector(teamCodecStore);
	// Setting up and replacing credentials are paused separately, and only for the team they were started for
	const pauseKey = `${teamId}:${initial ? 'replace' : 'set-up'}`;
	const [resumed] = useState(() => {
		const paused = pausedSetup.get();
		return paused?.key === pauseKey ? paused : undefined;
	});
	const fresh = () => ({ draft: draftFrom(initial), page: initial ? 1 : 0 });
	const [draft, setDraft] = useState(() => resumed?.draft ?? fresh().draft);
	// Replacing credentials starts at the details, since the kind is already chosen
	const [page, setPage] = useState(() => resumed?.page ?? fresh().page);
	const [run, setRun] = useState<Run>({ state: 'running', step: 'list' });
	const update = (changes: Partial<Draft>) => setDraft((current) => ({ ...current, ...changes }));
	const unlocked = typeof codec === 'object' ? codec : undefined;
	const running = page === 2 && isRunning(run);
	const webSftp = draft.kind === 'sftp' && !STUDIO_NATIVE && !iosCloud;
	const close = () => {
		// Closing mid-check could save the connection after the dialog is gone
		if (running) {
			return;
		}
		const changed = JSON.stringify(draft) !== JSON.stringify(fresh().draft);
		// A check that's shown its result reopens at the details, to change them and check again
		pausedSetup.set(changed ? { key: pauseKey, draft, page: Math.min(page, 1) } : undefined);
		onClose();
	};
	const finish = () => {
		pausedSetup.set(undefined);
		onClose();
	};

	async function checkAndSave(override?: CheckResult) {
		if (!unlocked) {
			return;
		}
		const connection = connectionFrom(draft);
		setPage(2);
		let result = override;
		if (!result) {
			setRun({ state: 'running', step: 'list' });
			result = await checkConnection(connection, (step) => setRun({ state: 'running', step }));
			if (!result.ok) {
				setRun({ state: 'failed', result });
				return;
			}
		}
		if (!result.ok && result.restriction) {
			connection.restriction = result.restriction;
		}
		setRun(result.ok ? { state: 'running', step: 'save' } : { state: 'failed', result, saving: true });
		const error = await encodeForSave(unlocked, connection, save);
		if (error === undefined) {
			setRun({ state: 'done', result });
		} else {
			setRun(result.ok ? { state: 'save-failed', error } : { state: 'failed', result, error });
		}
	}

	function submit(event: SubmitEvent<HTMLFormElement>) {
		event.preventDefault();
		if (page === 1 && !webSftp && missingFields(draft).length === 0 && unlocked) {
			void checkAndSave();
		}
	}

	let content;
	let actions;
	if (page === 0) {
		content = (
			<ProviderPicker
				onPick={(kind) => {
					update(kind === draft.kind ? {} : { kind, preset: '' });
					setPage(1);
				}}
			/>
		);
		actions = <Button label="Cancel" variant="ghost" onClick={close} />;
	} else if (page === 1) {
		content = (
			<VStack gap={4}>
				{!webSftp && codec === 'needs-secret' && <NeedsSecret isAdmin />}
				<ConnectionFields draft={draft} update={update} showSetup={initial === undefined} />
			</VStack>
		);
		actions = (
			<>
				<Button label="Back" variant="ghost" onClick={() => setPage(0)} />
				{!webSftp && <CheckButton draft={draft} isUnlocked={unlocked !== undefined} />}
			</>
		);
	} else {
		content = <CheckOutcome run={run} readOnly={draft.readOnly} />;
		actions =
			run.state === 'done' ? (
				<Button label="Done" variant="primary" onClick={finish} />
			) : (
				<>
					<Button label="Back" variant="ghost" isDisabled={running} onClick={() => setPage(1)} />
					<CheckActions run={run} isUnlocked={unlocked !== undefined} checkAndSave={checkAndSave} />
				</>
			);
	}

	return (
		<Dialog isOpen onOpenChange={(open) => !open && close()} width={600} purpose="form">
			<form onSubmit={submit}>
				<Layout
					// Fill, so the longest step scrolls inside the dialog instead of pushing the footer out of it
					height="fill"
					padding={4}
					defaultHasDividers
					header={
						<>
							<DialogHeader
								title={initial ? 'Replace storage credentials' : 'Configure remote storage'}
								subtitle={
									page === 0 ? (
										sectionDescription
									) : (
										<HStack gap={1.5} vAlign="center">
											<ProviderIcon kind={draft.kind} size="sm" />
											{kindLabel(draft.kind)}
										</HStack>
									)
								}
								onOpenChange={(open) => !open && close()}
								hasDivider={false}
							/>
							{/* A position indicator only, the footer's buttons are how to move between steps */}
							<LayoutHeader hasDivider={false}>
								<Stepper activeStep={page} label="Storage setup" density="compact">
									{pages.map((name, index) => (
										<Step key={name} step={index} label={name} />
									))}
								</Stepper>
							</LayoutHeader>
						</>
					}
					content={<LayoutContent>{content}</LayoutContent>}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								{actions}
							</HStack>
						</LayoutFooter>
					}
				/>
			</form>
		</Dialog>
	);
}

const styles = stylex.create({
	setupSteps: {
		display: 'grid',
		gap: spacingVars['--spacing-3'],
		margin: 0,
		paddingInlineStart: spacingVars['--spacing-5'],
		listStyleType: 'decimal',
	},
	// People copy these, ex. to find the key in the provider's console
	selectable: { userSelect: 'text' },
});

const exported = (file: ListedFile) => ({
	kind: file.kind,
	path: file.path,
	size: file.size,
	camera: file.camera,
	offset: file.offset,
	youtube: file.youtube,
	missing: file.missing,
});

/**
 * Everything Cloud has about the team's runs, by the paths of their files, see the log-storage spec's export runs.
 * Files that aren't in a run yet, ex. ones another tool added without one, are listed on their own.
 */
function exportRuns({ runs, files }: CloudRuns): Blob {
	const byRun = groupBy(files, (file) => file.runId);
	const body = {
		version: 1,
		exportedAt: new Date().toISOString(),
		runs: runs.map((run) => ({
			start: run.start,
			duration: run.duration,
			event: run.event,
			match: run.match,
			team: run.team,
			auto: run.auto,
			teleop: run.teleop,
			files: (byRun.get(run.id) ?? []).map((file) => exported(file)),
		})),
		files: (byRun.get(undefined) ?? []).map((file) => exported(file)),
	};
	return new Blob([`${JSON.stringify(body, null, '\t')}\n`], { type: 'application/json' });
}

function ExportRunsButton() {
	const runs = useCloudRuns();
	return (
		<Button
			label="Export runs"
			variant="ghost"
			isDisabled={!runs}
			onClick={() => {
				if (runs) {
					void saveFileAs(
						exportRuns(runs),
						'doglog-runs.json',
						{ name: 'JSON', extensions: ['json'] },
						'Exported runs',
					);
				}
			}}
		/>
	);
}

/** The connected storage's kind and location, with admins' buttons to replace its credentials, export, or disconnect */
function ConnectedStorage({ isAdmin, onReplace }: { isAdmin: boolean; onReplace: () => void }) {
	const team = useTeamStorage();
	const codec = useSelector(teamCodecStore);
	const remove = useMutation(api.storage.remove);
	const [disconnecting, setDisconnecting] = useState(false);
	const connection = team?.connection;
	return (
		<UtilityPageSection
			title="Storage"
			description="Your team can browse and download logs and match videos from this storage."
		>
			<VStack gap={3}>
				<Card variant="muted" width="100%" padding={4}>
					<VStack gap={3}>
						<HStack gap={3} vAlign="center">
							<ProviderIcon kind={!connection || connection.kind === 'sftp' ? 'sftp' : connection.provider} />
							<Text type="label">{connection ? connectionKind(connection) : 'Connected'}</Text>
						</HStack>
						{connection ? (
							<MetadataList>
								{connection.restriction && (
									<MetadataListItem label="Access">{accessLabels[connection.restriction]}</MetadataListItem>
								)}
								{connection.restriction === 'read-only' && (
									<MetadataListItem label="Cloud API">Off in read-only mode</MetadataListItem>
								)}
								{savedFields(connection).map(([label, value, isCode]) => (
									<MetadataListItem key={label} label={label}>
										<span {...stylex.props(styles.selectable)}>{isCode === true ? <Code>{value}</Code> : value}</span>
									</MetadataListItem>
								))}
							</MetadataList>
						) : codec === 'needs-secret' ? (
							<Text color="secondary">
								Follow the steps under Team to get the encryption key and view this connection.
							</Text>
						) : (
							<Text color="secondary">Loading the connection on this device…</Text>
						)}
					</VStack>
				</Card>
				{isAdmin && (
					<HStack gap={2} wrap="wrap">
						<Button label="Replace credentials" isDisabled={!team} onClick={onReplace} />
						<ExportRunsButton />
						<Button label="Disconnect" variant="ghost" onClick={() => setDisconnecting(true)} />
					</HStack>
				)}
			</VStack>
			<ConfirmCloudDialog
				open={disconnecting}
				onOpenChange={setDisconnecting}
				label="Disconnect"
				destructive
				title="Disconnect the team’s storage?"
				description="Members’ Studio stops reaching it. Nothing in the storage or the team’s runs is deleted, and members may still have its credentials until you replace them."
				failureMessage="Couldn’t disconnect the storage. Try again."
				onConfirm={() => remove()}
			/>
		</UtilityPageSection>
	);
}

/** The team's storage: set up and managed by admins, described to members without its credentials */
export function TeamStorageSettings({ team }: { team: FunctionReturnType<typeof api.teams.getMine> }) {
	const stored = useQuery(api.storage.get);
	const local = useTeamStorage();
	const codec = useSelector(teamCodecStore);
	const dialog = useSelector(storageDialogStore);
	if (!team || stored === undefined) {
		return null;
	}
	const isAdmin = team.role === 'admin';
	return (
		<>
			{stored === null ? (
				<UtilityPageSection title="Storage" description={sectionDescription}>
					{isAdmin && codec === 'needs-secret' ? (
						<Text color="secondary">
							Follow the steps under Team to get the encryption key before configuring remote storage.
						</Text>
					) : isAdmin ? (
						<HStack>
							<Button
								label="Configure remote storage"
								isDisabled={codec === undefined}
								variant="primary"
								onClick={() => storageDialogStore.set('set-up')}
							/>
						</HStack>
					) : (
						<Text color="secondary">Your team doesn’t have storage yet. A team admin can set it up here.</Text>
					)}
				</UtilityPageSection>
			) : (
				<ConnectedStorage isAdmin={isAdmin} onReplace={() => storageDialogStore.set('replace')} />
			)}
			{/* Kept here so the dialog stays open while the section switches to the saved connection */}
			<AnimatePresence>
				{dialog && (
					<ConnectionDialog
						teamId={team.id}
						initial={dialog === 'replace' ? local?.connection : undefined}
						onClose={() => storageDialogStore.set(undefined)}
					/>
				)}
			</AnimatePresence>
			<Divider />
		</>
	);
}
