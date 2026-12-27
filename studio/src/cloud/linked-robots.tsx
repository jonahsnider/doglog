import { AnimatePresence } from 'motion/react';
import { toastManager } from '@/components/toast';
import { connectRemote } from '@/data/source';
import { relayAvailability, connectRemotely } from '@/relay/destinations';
import { relayRobots, relaySupported } from '@/relay/state';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { ListItem } from '@astryxdesign/core/List';
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuDivider,
	DropdownMenuItem,
} from '@astryxdesign/core/DropdownMenu';
import EllipsisIcon from 'lucide-react/icons/ellipsis';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { useConvex, useConvexConnectionState, useMutation, useQuery } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useState } from 'react';
import { SettingsGroup } from '@/components/settings-group';
import { UtilityPageSection } from '@/components/utility-page';
import { connectedRobot, verifiedLink, requestSharing, robotLinks } from '@/dashboards/scope';
import { robotTargetStore } from '@/settings';
import { api } from '../../../cloud/convex/_generated/api.js';
import type { Id } from '../../../cloud/convex/_generated/dataModel';
import { ConfirmCloudDialog } from './confirm-cloud-action';

import { uploadSettings } from './systemcore';
type Action = { kind: 'uploads'; id: Id<'robotLinks'>; hash: string; name: string } | LinkAction;
type LinkAction =
	| { kind: 'rename' | 'unlink'; robotId: string; id: Id<'robotLinks'>; name: string }
	| { kind: 'link'; robotId: string; replace: Id<'robotLinks'> | null; name: string };

export function LinkedRobots() {
	const setEnabled = useMutation(api.relay.setEnabled);
	const directory = useSelector(relayRobots);
	const robots = useQuery(api.teams.linkedRobots);
	const team = useQuery(api.teams.getMine);
	const setUploads = useMutation(api.teams.setSystemcoreUploads);
	const stored = useQuery(api.storage.get);
	const devices = useQuery(api.teams.systemcores);
	const connected = useSelector(connectedRobot);
	const target = useSelector(robotTargetStore);
	const status = useSelector(verifiedLink);
	const { isWebSocketConnected: ready } = useConvexConnectionState();
	const [action, setAction] = useState<Action>();
	return (
		<>
			<UtilityPageSection
				title="Linked robots"
				description="Link a robot so everyone on its network can work together on your team’s Cloud dashboards. Changes sync automatically."
			>
				<SettingsGroup maxHeight="26.5rem">
					{robots?.map((robot) => {
						const device = devices?.find((row) => row.id === robot.id);
						const hash = team?.role === 'admin' ? device?.hash : undefined;
						const relay = relaySupported ? directory?.find((link) => link.id === robot.id) : undefined;
						return (
							<ListItem
								key={robot.id}
								label={robot.name}
								description={
									<>
										{relay && (
											<>
												Relay ({relayAvailability(relay).toLowerCase()})
												{relay.viewers.length > 0 && ` viewed by ${relay.viewers.join(', ')}`}
												<br />
											</>
										)}
										{device?.uploads === true && (
											<>
												Automatic log uploads on
												<br />
											</>
										)}
										{robot.robotId} ({connected === robot.robotId ? 'connected' : 'disconnected'})
									</>
								}
								endContent={
									<DropdownMenu
										button={{
											label: `Options for ${robot.name}`,
											isIconOnly: true,
											icon: <EllipsisIcon />,
											variant: 'ghost',
											size: 'sm',
										}}
										hasChevron={false}
										alignment="end"
									>
										{relay?.enabled === true && (
											<>
												<DropdownMenuItem
													label={connectRemotely}
													isDisabled={!ready}
													onClick={() => void connectRemote(relay)}
												/>
												<DropdownMenuDivider />
											</>
										)}
										{relay && (
											<DropdownMenuCheckboxItem
												label="Relay for team"
												value={relay.enabled}
												isDisabled={!ready}
												hasCloseOnSelect
												onChange={(enabled) => {
													void setEnabled({ linkId: relay.id, enabled }).catch(() => {
														toastManager.add({ type: 'error', title: 'Couldn’t update Relay access. Try again.' });
													});
												}}
											/>
										)}
										{hash !== undefined && device && team && (
											<DropdownMenuCheckboxItem
												label="Upload logs automatically"
												value={device.uploads}
												isDisabled={!ready}
												hasCloseOnSelect
												onChange={(enabled) => {
													if (enabled) {
														setAction({ kind: 'uploads', id: robot.id, name: robot.name, hash });
														return;
													}
													void setUploads({ linkId: robot.id, hash, epoch: team.epoch }).catch(() =>
														toastManager.add({ type: 'error', title: 'Couldn’t stop automatic uploads. Try again.' }),
													);
												}}
											/>
										)}
										{(relay !== undefined || hash !== undefined) && <DropdownMenuDivider />}
										<DropdownMenuItem
											label="Rename"
											isDisabled={!ready}
											onClick={() => setAction({ kind: 'rename', ...robot })}
										/>
										<DropdownMenuItem
											label="Unlink"
											isDisabled={!ready}
											onClick={() => setAction({ kind: 'unlink', ...robot })}
										/>
									</DropdownMenu>
								}
							/>
						);
					})}
					{connected === undefined ? (
						<ListItem
							label="Connect a robot"
							description={target ? `Looking for ${target}…` : 'Set a robot connection in Settings.'}
							endContent={target ? <Button label="Connect" onClick={requestSharing} /> : undefined}
						/>
					) : (
						robots?.some((robot) => robot.robotId === connected) === false && (
							<ListItem
								label={`Robot at ${target}`}
								description={connected}
								endContent={
									<Button
										label="Link robot"
										isDisabled={!ready || !status}
										onClick={() => {
											if (status?.robotId === connected) {
												setAction({ kind: 'link', robotId: connected, replace: status.id, name: `Robot ${target}` });
											}
										}}
									/>
								}
							/>
						)
					)}
				</SettingsGroup>
			</UtilityPageSection>
			<Divider />
			<AnimatePresence>
				{action?.kind === 'uploads' && team ? (
					<ConfirmCloudDialog
						open
						onOpenChange={() => setAction(undefined)}
						title={`Upload logs automatically from ${action.name}?`}
						label="Enable uploads"
						description="Systemcore will use your team’s storage credentials to upload finished logs directly, even when no laptop is connected."
						failureMessage="Couldn’t enable uploads. Try again."
						onConfirm={async () => {
							const uploads = await uploadSettings(action.id, action.hash, team.id, team.epoch, stored);
							await setUploads({ linkId: action.id, epoch: team.epoch, hash: action.hash, uploads });
						}}
					/>
				) : (
					action && action.kind !== 'uploads' && <RobotLinkDialog action={action} close={() => setAction(undefined)} />
				)}
			</AnimatePresence>
		</>
	);
}

function RobotLinkDialog({ action, close }: { action: LinkAction; close: () => void }) {
	const client = useConvex();
	const link = useMutation(api.teams.linkRobot);
	const update = useMutation(api.teams.updateRobotLink);
	const [draft, setName] = useState<string>();
	const name = draft ?? action.name;
	async function confirm() {
		if (!client.connectionState().isWebSocketConnected) {
			throw new ConvexError('Connect to Cloud to manage robot links.');
		}
		if (action.kind === 'link') {
			const current = verifiedLink.get();
			if (
				!current ||
				current.robotId !== action.robotId ||
				current.id !== action.replace ||
				connectedRobot.get() !== action.robotId
			) {
				throw new ConvexError('The robot connection changed. Try again.');
			}
			await link({ membershipId: current.membershipId, robotId: action.robotId, replace: action.replace, name });
		} else {
			await update({ id: action.id, name: action.kind === 'unlink' ? null : name });
			if (action.kind === 'unlink') {
				robotLinks.set((old) => (old[action.robotId] === action.id ? { ...old, [action.robotId]: '' } : old));
			}
		}
	}
	return (
		<ConfirmCloudDialog
			open
			onOpenChange={close}
			{...dialogCopy(action)}
			failureMessage="Couldn’t update the robot link. Try again."
			onConfirm={confirm}
		>
			{action.kind === 'unlink' ? undefined : (
				<TextInput label="Robot name" value={name} onChange={setName} autoComplete="off" hasSpellCheck={false} />
			)}
		</ConfirmCloudDialog>
	);
}

function dialogCopy(action: LinkAction) {
	if (action.kind === 'unlink') {
		return {
			title: `Unlink ${action.name}?`,
			label: 'Unlink robot',
			destructive: true,
			description: 'Syncing stops when devices learn about this change. Anyone who received a copy can keep it.',
		};
	}
	if (action.kind === 'rename') {
		return { title: 'Rename robot', label: 'Save', description: 'Everyone on your team will see this name.' };
	}
	const transfer = action.kind === 'link' && action.replace !== null;
	const warning = transfer ? 'This robot is linked to another team. Continuing disconnects that team. ' : '';
	return {
		title: transfer ? 'Transfer this robot to your team?' : 'Link this robot to your team?',
		label: transfer ? 'Transfer robot' : 'Link robot',
		destructive: transfer,
		description: `${warning}Everyone on the robot network can view, edit, and close all your team’s dashboards without signing in. This also works with end-to-end encryption. Devices can keep local copies.`,
	};
}
