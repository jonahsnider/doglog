import { ListItem } from '@astryxdesign/core/List';
import { Timestamp } from '@astryxdesign/core/Timestamp';
import { useSelector } from '@tanstack/react-store';
import { useMutation, useQuery } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { SettingsGroup } from '@/components/settings-group';
import { api } from '../../../cloud/convex/_generated/api.js';
import { AgentIcon } from './agent-icon';
import { ConfirmCloudAction } from './confirm-cloud-action';
import { cloudSessionStore } from './session';

type Connection = NonNullable<FunctionReturnType<typeof api.agents.list>>[number];

/** Agents connected through the hosted MCP server: the member's own, and the team's for admins. See the cloud-mcp spec. */
export function ConnectedAgents() {
	const connections = useQuery(api.agents.list);
	if (!connections || connections.length === 0) {
		return null;
	}
	return (
		<SettingsGroup title="Connected agents" maxHeight="26.5rem">
			{connections.map((connection) => (
				<ConnectedAgent key={connection.id} connection={connection} />
			))}
		</SettingsGroup>
	);
}

function ConnectedAgent({ connection }: { connection: Connection }) {
	const disconnect = useMutation(api.agents.disconnect);
	const yours = useSelector(cloudSessionStore, (session) => session?.membershipId === connection.membershipId);
	let actsAs = 'Acts on your behalf';
	if (connection.kind === 'team') {
		actsAs = `Shared with the team by ${yours ? 'you' : (connection.connectedBy ?? 'an unnamed account')}`;
	}
	return (
		<ListItem
			startContent={<AgentIcon name={connection.clientName} size="md" />}
			label={connection.clientName}
			description={
				<>
					{actsAs}{' '}
					{connection.lastUsedAt === null ? (
						'(not used yet)'
					) : (
						<>
							(last used{' '}
							<Timestamp value={connection.lastUsedAt / 1000} format="relative" type="inherit" color="inherit" isLive />
							)
						</>
					)}
				</>
			}
			endContent={
				<ConfirmCloudAction
					label="Disconnect"
					title={`Disconnect ${connection.clientName}?`}
					description={
						connection.kind === 'member'
							? 'It stops working right away. You can connect it again from the agent.'
							: 'It stops working right away for the whole team. Any admin can connect it again from the agent.'
					}
					failureMessage="Couldn’t disconnect the agent. Try again."
					destructive
					onConfirm={() => disconnect({ id: connection.id, kind: connection.kind })}
				/>
			}
		/>
	);
}
