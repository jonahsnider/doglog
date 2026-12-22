import { type RegisteredRouter, useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import CloudIcon from 'lucide-react/icons/cloud';
import RadioTowerIcon from 'lucide-react/icons/radio-tower';
import { cloudAccountStore, cloudSessionStore } from '@/cloud/session';
import type { PaletteItem } from '@/commands/palette-items';
import type { MenuEntry } from '@/components/app-context-menu';
import { connectRemote } from '@/data/source';
import { lastRelayTarget, relayRobots, relaySupported, relayVersion, type RelayRobot } from './state';

export const connectRemotely = 'Connect remotely';

export function relayAvailability(robot: RelayRobot) {
	if (!robot.enabled) {
		return 'Disabled';
	}
	return robot.providers.some((provider) => provider.version === relayVersion) ? 'Available' : 'Offline';
}

export function relayChoices(router: RegisteredRouter) {
	return choices(
		router,
		relayRobots.get(),
		lastRelayTarget.get(),
		cloudAccountStore.get() !== null,
		cloudSessionStore.get() !== null,
	);
}

function choices(
	router: RegisteredRouter,
	robots: RelayRobot[] | undefined,
	last: string,
	signedIn: boolean,
	hasTeam: boolean,
): (PaletteItem & { run: () => void })[] {
	const manage = () => void router.navigate({ to: '/cloud' });
	if (robots === undefined || robots.length === 0) {
		const label = signedIn
			? hasTeam
				? robots === undefined
					? 'Check Cloud connection'
					: 'Link a robot in Cloud'
				: 'Create or join a team'
			: 'Sign in to Cloud';
		return [{ id: 'relay:cloud', label, kind: 'Page', icon: CloudIcon, run: manage }];
	}

	return robots
		.toSorted((a, b) => Number(b.id === last) - Number(a.id === last))
		.map((robot) => ({
			id: `relay:${robot.id}`,
			label: robot.name,
			detail: robot.enabled ? relayAvailability(robot) : 'Disabled (manage in Cloud)',
			icon: robot.enabled ? RadioTowerIcon : CloudIcon,
			kind: robot.enabled ? 'Command' : 'Page',
			run: robot.enabled ? () => void connectRemote(robot) : manage,
		}));
}

export function useRelayEntry(): MenuEntry[] {
	const router = useRouter();
	const robots = useSelector(relayRobots);
	const last = useSelector(lastRelayTarget);
	const account = useSelector(cloudAccountStore);
	const session = useSelector(cloudSessionStore);
	if (!relaySupported) {
		return [];
	}
	return [
		{
			label: connectRemotely,
			items: choices(router, robots, last, account !== null, session !== null).map((item) => ({
				id: item.id,
				label: item.label,
				description: item.detail ?? '',
				onSelect: item.run,
			})),
		},
	];
}
