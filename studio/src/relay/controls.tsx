import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Popover } from '@astryxdesign/core/Popover';
import { Text } from '@astryxdesign/core/Text';
import { useSelector } from '@tanstack/react-store';
import UsersIcon from 'lucide-react/icons/users';
import PauseIcon from 'lucide-react/icons/pause';
import GlobeIcon from 'lucide-react/icons/globe';
import TriangleAlertIcon from 'lucide-react/icons/triangle-alert';
import { useState } from 'react';
import { MenuEntries } from '@/components/app-context-menu';
import { TextMorph } from '@/components/text-morph';
import { SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';
import { formatSize } from '@/sync/format';
import { suggestedResume } from './pause';
import { relayEligible, relayError, relayPausedUntil, relayProvider, relayViewers, type RelayStats } from './state';

function pauseDescription(until: number) {
	return until === -1
		? 'Sharing paused on this device'
		: `Sharing paused until ${new Date(until).toLocaleString(undefined, { weekday: 'long', hour: 'numeric', minute: '2-digit' })}`;
}

function SharingButton({ until }: { until: number }) {
	const [suggestion, setSuggestion] = useState(() => suggestedResume(new Date()));
	if (until !== 0) {
		return <Button size="sm" label="Resume sharing" onClick={() => relayPausedUntil.set(0)} />;
	}
	return (
		<DropdownMenu
			button={{ label: 'Pause sharing', size: 'sm' }}
			onOpenChange={(open) => {
				if (open) {
					setSuggestion(suggestedResume(new Date()));
				}
			}}
		>
			<MenuEntries
				items={[
					{ label: 'For 1 hour', onSelect: () => relayPausedUntil.set(Date.now() + 3600000) },
					{ label: suggestion.label, onSelect: () => relayPausedUntil.set(suggestion.until) },
					{ label: 'Indefinitely', onSelect: () => relayPausedUntil.set(-1) },
				]}
			/>
		</DropdownMenu>
	);
}

export function RelaySetting() {
	const until = useSelector(relayPausedUntil);
	return (
		<HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
			<VStack gap={1}>
				<Text type="label">Relay</Text>
				<Text type="supporting" color="secondary">
					{until ? pauseDescription(until) : 'Share live data from linked robots with your team through this device.'}
				</Text>
			</VStack>
			<SharingButton until={until} />
		</HStack>
	);
}

function Connection({ peer }: { peer: RelayStats }) {
	const details = [
		peer.relayed === undefined ? undefined : peer.relayed ? 'Relayed' : 'Direct',
		peer.bytesPerSecond === undefined ? undefined : `${formatSize(peer.bytesPerSecond)}/s`,
		peer.delayMs === undefined ? undefined : `~${Math.round(peer.delayMs)} ms delay`,
		peer.rttMs === undefined ? undefined : `${Math.round(peer.rttMs)} ms round trip`,
	].filter(Boolean);
	return (
		<VStack gap={1}>
			<Text>{peer.name}</Text>
			{peer.degraded === true && <Text type="supporting">Poor connection</Text>}
			{details.length > 0 && (
				<Text type="supporting" color="secondary">
					{details.join(', ')}
				</Text>
			)}
		</VStack>
	);
}

function ViewingDetails({ provider, error }: { provider: RelayStats | undefined; error: string | undefined }) {
	return (
		<>
			<Text type="supporting" color="secondary">
				Read-only live data
			</Text>
			{error !== undefined && <Text>{error}</Text>}
			{provider ? (
				<Connection peer={provider} />
			) : (
				error === undefined && <Text>Waiting for a teammate to connect to the robot.</Text>
			)}
		</>
	);
}

function SharingDetails({ viewers, until, count }: { viewers: RelayStats[]; until: number; count: string }) {
	const upload = viewers.reduce((total, peer) => total + (peer.bytesPerSecond ?? 0), 0);
	return (
		<>
			<Text type="supporting" color="secondary">
				{until ? pauseDescription(until) : `${count}, ${formatSize(upload)}/s upload`}
			</Text>
			{viewers.map((peer, index) => (
				// oxlint-disable-next-line react/no-array-index-key -- Display names can repeat across devices and viewer stats have no ID.
				<Connection key={index} peer={peer} />
			))}
			<SharingButton until={until} />
		</>
	);
}

function viewerLabel(provider: RelayStats | undefined, error: string | undefined) {
	if (error !== undefined) {
		return error;
	}
	if (provider?.degraded === true) {
		return 'Poor connection';
	}
	return provider ? `Via ${provider.name}` : 'Waiting for a teammate…';
}

function SharingStatus() {
	const eligible = useSelector(relayEligible);
	const viewers = useSelector(relayViewers);
	const until = useSelector(relayPausedUntil);
	if (!eligible || (viewers.length === 0 && until === 0)) {
		return null;
	}
	const count = `${viewers.length} ${viewers.length === 1 ? 'viewer' : 'viewers'}`;
	return (
		<StatusButton
			label={until ? 'Relay paused' : `Relay (${count})`}
			icon={until ? PauseIcon : UsersIcon}
			warning={viewers.some((peer) => peer.degraded === true)}
		>
			<SharingDetails viewers={viewers} until={until} count={count} />
		</StatusButton>
	);
}

export function RelayStatus({ remote }: { remote: boolean }) {
	const provider = useSelector(relayProvider);
	const error = useSelector(relayError);
	if (!remote) {
		return <SharingStatus />;
	}
	return (
		<StatusButton
			label={viewerLabel(provider, error)}
			icon={GlobeIcon}
			warning={provider?.degraded === true || error !== undefined}
		>
			<ViewingDetails provider={provider} error={error} />
		</StatusButton>
	);
}

function StatusButton({
	label,
	icon,
	warning,
	children,
}: {
	label: string;
	icon: typeof GlobeIcon;
	warning: boolean;
	children: React.ReactNode;
}) {
	const Icon = warning ? TriangleAlertIcon : icon;
	return (
		<SidebarMenuItem>
			<Popover
				label="Relay details"
				width={280}
				alignment="start"
				content={
					<VStack gap={3}>
						<Text>DogLog Relay</Text>
						{children}
					</VStack>
				}
			>
				<SidebarMenuButton size="sm" tooltip={label} aria-label={label}>
					<Icon color={warning ? 'var(--color-icon-warning)' : undefined} />
					<TextMorph as="span">{label}</TextMorph>
				</SidebarMenuButton>
			</Popover>
		</SidebarMenuItem>
	);
}
