import { AnimatePresence } from 'motion/react';
import { toastManager } from '@/components/toast';
import { connectRemote } from '@/data/source';
import { relayAvailability, connectRemotely } from '@/relay/destinations';
import { relayRobots, relaySupported, type RelayRobot } from '@/relay/state';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { ListItem } from '@astryxdesign/core/List';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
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

type Action =
	| { kind: 'rename' | 'unlink'; robotId: string; id: Id<'robotLinks'>; name: string }
	| { kind: 'link'; robotId: string; replace: Id<'robotLinks'> | null; name: string };

function relayActions(
	robot: RelayRobot | undefined,
	ready: boolean,
	setEnabled: ReturnType<typeof useMutation<typeof api.relay.setEnabled>>,
) {
	if (!robot) {
		return [];
	}
	const actions = [];
	if (robot.enabled) {
		actions.push({
			id: 'connect-remotely',
			label: connectRemotely,
			isDisabled: !ready,
			onClick: () => void connectRemote(robot),
		});
	}
	actions.push({
		id: 'relay',
		label: robot.enabled ? 'Disable Relay for team' : 'Enable Relay for team',
		isDisabled: !ready,
		onClick: () =>
			void setEnabled({ linkId: robot.id, enabled: !robot.enabled }).catch(() => {
				toastManager.add({ type: 'error', title: 'Couldn’t update Relay access. Try again.' });
			}),
	});
	return actions;
}

export function LinkedRobots() {
	const setEnabled = useMutation(api.relay.setEnabled);
	const directory = useSelector(relayRobots);
	const robots = useQuery(api.teams.linkedRobots);
	const connected = useSelector(connectedRobot);
	const target = useSelector(robotTargetStore);
	const status = useSelector(verifiedLink);
	const { isWebSocketConnected: ready } = useConvexConnectionState();
	const [action, setAction] = useState<Action>();
	return (
		<>
			<UtilityPageSection
				title="Linked robots"
				description="Link a robot to sync dashboard changes between its local network and Cloud. Anyone on that network can edit all your team’s Cloud dashboards without signing in."
			>
				<SettingsGroup maxHeight="26.5rem">
					{robots?.map((robot) => {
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
										{robot.robotId} ({connected === robot.robotId ? 'connected' : 'disconnected'})
									</>
								}
								endContent={
									<MoreMenu
										label={`Options for ${robot.name}`}
										size="sm"
										alignment="end"
										items={[
											...relayActions(relay, ready, setEnabled),
											{
												id: 'rename',
												label: 'Rename',
												isDisabled: !ready,
												onClick: () => setAction({ kind: 'rename', ...robot }),
											},
											{
												id: 'unlink',
												label: 'Unlink',
												isDisabled: !ready,
												onClick: () => setAction({ kind: 'unlink', ...robot }),
											},
										]}
									/>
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
				{action && <RobotLinkDialog action={action} close={() => setAction(undefined)} />}
			</AnimatePresence>
		</>
	);
}

function RobotLinkDialog({ action, close }: { action: Action; close: () => void }) {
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

function dialogCopy(action: Action) {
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
		description: `${warning}Anyone on the robot network can read, edit, and close all your team’s dashboards, even with end-to-end encryption on. Copies can remain on their devices.`,
	};
}
