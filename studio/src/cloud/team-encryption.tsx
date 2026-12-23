import { AnimatePresence } from 'motion/react';
// The Team section's end-to-end encryption controls, see the team-secret spec
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@/components/dialog';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Switch } from '@astryxdesign/core/Switch';
import { Table, type TableColumn, proportional } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { useSelector } from '@tanstack/react-store';
import { useConvex, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import LockOpenIcon from 'lucide-react/icons/lock-open';
import LockIcon from 'lucide-react/icons/lock';
import { type ReactNode, useState } from 'react';
import { toastManager } from '@/components/toast';
import { storageDialogStore } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';
import { AddDevice, NeedsSecret } from './add-device';
import { ConfirmCloudDialog } from './confirm-cloud-action';
import { encryptWithNewSecret, resetTeamSecret, turnOffEncryption } from './encryption-change';
import { teamCodecStore } from './team-secret';

type Team = NonNullable<FunctionReturnType<typeof api.teams.getMine>>;

type Row = { id: string; label: string; off: ReactNode; on: ReactNode };

const teamOnlyLabel = 'Only your team can read it';
const cloudLabel = 'DogLog Cloud can read it';
// Icons don't follow the column's text alignment, so they're centered themselves
const teamOnly = (
	<HStack hAlign="center">
		<Icon icon={LockIcon} color="success" label={teamOnlyLabel} />
	</HStack>
);
const cloud = (
	<HStack hAlign="center">
		<Icon icon={LockOpenIcon} color="secondary" label={cloudLabel} />
	</HStack>
);

const rows: Row[] = [
	{ id: 'logs', label: 'Logs and videos', off: teamOnly, on: teamOnly },
	{ id: 'runs', label: 'Runs: file names, times, and details', off: cloud, on: cloud },
	{ id: 'dashboards', label: 'Dashboards: names, layouts, and entry names', off: cloud, on: teamOnly },
	{ id: 'credentials', label: 'Storage credentials', off: cloud, on: teamOnly },
	{ id: 'teammate', label: 'Adding a teammate', off: 'Invite link', on: 'Invite link' },
	{
		id: 'device',
		label: 'Adding your own device',
		off: 'Sign in',
		on: 'Sign in, then open an Add a device link from another device',
	},
	{ id: 'sign-out', label: 'Signing out', off: 'Nothing to redo', on: 'Open a link again after signing back in' },
	{
		id: 'lost',
		label: 'Losing every device and link',
		off: 'Nothing is lost',
		on: 'Dashboards and the storage connection are gone',
	},
	{
		id: 'support',
		label: 'Help from DogLog support',
		off: 'Support can look at your dashboards',
		on: 'Support can’t see or recover your dashboards',
	},
	{ id: 'trust', label: 'Who you trust', off: 'DogLog Cloud', on: 'The DogLog Studio app you run' },
];

const columns: TableColumn<Row>[] = [
	{ key: 'label', header: '', width: proportional(1), renderCell: ({ label }) => <Text type="label">{label}</Text> },
	{ key: 'off', header: 'Off', width: proportional(1), align: 'center', renderCell: ({ off }) => off },
	{ key: 'on', header: 'On', width: proportional(1), align: 'center', renderCell: ({ on }) => on },
];

/** What the icons in the table mean */
function Legend() {
	return (
		<HStack gap={4} wrap="wrap" hAlign="center">
			<HStack gap={1.5} vAlign="center">
				<Icon icon={LockIcon} color="success" size="sm" />
				<Text type="supporting" color="secondary">
					{teamOnlyLabel}
				</Text>
			</HStack>
			<HStack gap={1.5} vAlign="center">
				<Icon icon={LockOpenIcon} color="secondary" size="sm" />
				<Text type="supporting" color="secondary">
					{cloudLabel}
				</Text>
			</HStack>
		</HStack>
	);
}

function errorMessage(error: unknown, fallback: string) {
	if (error instanceof ConvexError && typeof error.data === 'string') {
		return error.data;
	}
	return error instanceof Error && error.message.startsWith('Your team') ? error.message : fallback;
}

/** Compares the modes before turning end-to-end encryption on or off, then offers to replace storage credentials */
function ChangeDialog({ team, onClose }: { team: Team; onClose: () => void }) {
	const client = useConvex();
	const codec = useSelector(teamCodecStore);
	const hasStorage = (useQuery(api.storage.get) ?? null) !== null;
	const turningOn = team.secretCheck === null;
	const [step, setStep] = useState<'compare' | 'changing' | 'credentials'>('compare');
	const current = typeof codec === 'object' ? codec : undefined;

	async function change() {
		if (!current) {
			return;
		}
		setStep('changing');
		try {
			await (turningOn ? encryptWithNewSecret(client, team, current) : turnOffEncryption(client, team, current));
		} catch (error) {
			toastManager.add({
				type: 'error',
				title: errorMessage(error, 'Couldn’t change end-to-end encryption. Try again.'),
			});
			setStep('compare');
			return;
		}
		// Cloud could read the credentials until now, see the team-secret spec's turn on end-to-end encryption
		if (turningOn && hasStorage) {
			setStep('credentials');
		} else {
			onClose();
		}
	}

	const close = (open: boolean) => {
		if (!open && step !== 'changing') {
			onClose();
		}
	};

	if (step === 'credentials') {
		return (
			<Dialog isOpen onOpenChange={close} width={480}>
				<Layout
					padding={4}
					header={
						<DialogHeader
							title="Replace your storage credentials?"
							subtitle="DogLog Cloud could read your storage credentials before you turned on end-to-end encryption. Replacing them with new ones from your storage provider makes sure only your team has them."
							onOpenChange={close}
							hasDivider={false}
						/>
					}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								<Button label="Skip" variant="ghost" onClick={onClose} />
								<Button
									label="Replace credentials"
									variant="primary"
									onClick={() => {
										onClose();
										storageDialogStore.set('replace');
									}}
								/>
							</HStack>
						</LayoutFooter>
					}
				/>
			</Dialog>
		);
	}

	return (
		<Dialog isOpen onOpenChange={close} width={760}>
			<Layout
				height="fill"
				padding={4}
				header={
					<DialogHeader
						title={turningOn ? 'Turn on end-to-end encryption?' : 'Turn off end-to-end encryption?'}
						subtitle={turningOn ? 'Current invite links stop working.' : 'Invite links keep working.'}
						onOpenChange={close}
						hasDivider={false}
					/>
				}
				content={
					<LayoutContent>
						<VStack gap={4}>
							{!turningOn && codec === 'needs-secret' && <NeedsSecret isAdmin />}
							<Table data={rows} idKey="id" columns={columns} density="compact" />
							<Legend />
						</VStack>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack gap={2} hAlign="end">
							<Button label="Cancel" variant="ghost" isDisabled={step === 'changing'} onClick={onClose} />
							<Button
								label={turningOn ? 'Turn on' : 'Turn off'}
								variant="primary"
								isDisabled={!current}
								isLoading={step === 'changing'}
								onClick={() => void change()}
							/>
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}

function resetAction(codec: ReturnType<typeof teamCodecStore.get>) {
	if (codec === 'needs-secret') {
		return 'reset';
	}
	return codec?.encrypted === true ? 'replace' : undefined;
}

/** The end-to-end encryption settings and Add a device */
export function TeamEncryption({ team }: { team: Team }) {
	const client = useConvex();
	const codec = useSelector(teamCodecStore);
	const [dialog, setDialog] = useState<'change' | 'replace' | 'reset'>();
	const isAdmin = team.role === 'admin';
	const on = team.secretCheck !== null;
	const hasSecret = typeof codec === 'object' && codec.encrypted;
	const canReset = on && isAdmin;
	const resetMode = resetAction(codec);
	const description = on
		? 'DogLog Cloud can only read your team’s runs, not its dashboards, storage credentials, logs, or videos.'
		: 'DogLog Cloud can read your team’s dashboards, storage credentials, and runs, but not its logs or videos.';

	return (
		<VStack gap={3}>
			<Switch
				label="End-to-end encryption"
				description={isAdmin ? description : `${description} Only admins can change this.`}
				value={on}
				isDisabled={!isAdmin || codec === undefined}
				onChange={() => setDialog('change')}
			/>
			{codec === 'needs-secret' && <NeedsSecret isAdmin={isAdmin} />}
			{(hasSecret || canReset) && (
				<HStack gap={2} wrap="wrap">
					{hasSecret && <AddDevice />}
					{canReset && (
						<Button
							label="Reset end-to-end encryption"
							variant="ghost"
							isDisabled={!resetMode}
							onClick={() => setDialog(resetMode)}
						/>
					)}
				</HStack>
			)}
			<AnimatePresence>
				{dialog === 'change' && <ChangeDialog team={team} onClose={() => setDialog(undefined)} />}
			</AnimatePresence>
			<ConfirmCloudDialog
				open={canReset && resetMode !== undefined && dialog === resetMode}
				onOpenChange={(open) => setDialog(open ? resetMode : undefined)}
				label="Reset end-to-end encryption"
				destructive={!hasSecret}
				title="Reset end-to-end encryption?"
				description={
					hasSecret
						? 'Encryption stays on. Existing invite and Add a device links stop working. Add your other devices again.'
						: 'Encryption stays on. This deletes your team’s Cloud dashboards, Cloud robot projects, and storage connection, but not your runs or models in storage. DogLog support can’t recover what’s deleted. Devices with dashboard copies upload them again after you add them back.'
				}
				failureMessage="Couldn’t reset end-to-end encryption. Try again."
				onConfirm={async () => {
					if (codec === 'needs-secret' && dialog === 'reset') {
						await resetTeamSecret(client, team);
					} else if (hasSecret && dialog === 'replace') {
						await encryptWithNewSecret(client, team, codec);
					}
				}}
			/>
		</VStack>
	);
}
