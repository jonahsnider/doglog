import { useQuery } from '@tanstack/react-query';
import { Text } from '@astryxdesign/core/Text';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { UtilityPageSection } from '@/components/utility-page';
import { cloudStatus } from './api';

const states = {
	waiting: 'Waiting for robot code',
	unlinked: 'No robot linked',
	setup: 'Connect to the robot from Studio while signed in to your team to finish setup.',
	offline: 'Cloud offline',
	error: 'Couldn’t load Cloud settings',
	connected: 'Connected',
};
const relay = { available: 'Available', off: 'Off', paused: 'Paused', connecting: 'Connecting…' };
const uploads = {
	off: 'Off',
	paused: 'Paused',
	checking: 'Syncing…',
	retry: 'Upload failed. Retrying soon.',
	current: 'Up to date',
};

function StatusRow({ label, value }: { label: string; value: string }) {
	return (
		<HStack hAlign="between" gap={4}>
			<Text>{label}</Text>
			<Text color="secondary">{value}</Text>
		</HStack>
	);
}
export function SystemcoreCloudStatus() {
	const { data, isError } = useQuery({
		queryKey: ['systemcore-cloud'],
		queryFn: async () => {
			const response = await fetch('/api/cloud');
			if (!response.ok) {
				throw new Error('Cloud status unavailable');
			}
			return cloudStatus.parse(await response.json());
		},
		refetchInterval: 3000,
		retry: false,
	});
	const status = isError ? undefined : data;
	return (
		<UtilityPageSection title="Cloud" description="Manage these settings in Studio under Cloud → Linked robots.">
			<VStack gap={3}>
				<Text>
					{status?.team === undefined
						? status
							? states[status.state]
							: isError
								? 'Cloud service unavailable'
								: 'Checking Cloud connection…'
						: `Linked to ${status.team}`}
				</Text>
				{status?.team !== undefined && status.state === 'offline' && <Text color="secondary">{states.offline}</Text>}
				{status?.relay && <StatusRow label="Relay" value={relay[status.relay]} />}
				{status?.uploads && <StatusRow label="Log uploads" value={uploads[status.uploads]} />}
				{status?.lastUpload !== undefined && (
					<StatusRow
						label="Last upload"
						value={new Date(status.lastUpload).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
					/>
				)}
			</VStack>
		</UtilityPageSection>
	);
}
