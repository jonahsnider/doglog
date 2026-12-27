import { createAtom } from '@tanstack/store';
import { identify, sharingPrefix } from './protocol';
import { toastManager } from '@/components/toast';
import { liveLink, connectedRobot, robotAddresses, robotLinks, verifiedLink } from '@/dashboards/scope';
import type { NtClient } from '@/nt/client';
import { connectSharing } from './nt-sync';

export const robotNetwork = createAtom<NtClient | undefined>(undefined);
export function identifyRobot(nt: NtClient, host: string, onConnectedChange: (connected: boolean) => void) {
	let active = true;
	let stop: (() => void) | undefined;
	let id: string | undefined;
	let canPublishLink = false;
	let linkTopic = '';

	function saveLink(value: string) {
		if (id === undefined) {
			return;
		}
		liveLink.set(value);
		const robot = id;
		robotLinks.set((old) => (old[robot] === value ? old : { ...old, [robot]: value }));
	}
	function updateLink() {
		const status = verifiedLink.get();
		if (!active || !canPublishLink || status === undefined || status.robotId !== id) {
			return;
		}
		const value = status.id ?? '';
		if (value === liveLink.get() || (value === '' && liveLink.get() === undefined)) {
			return;
		}
		if (status.id !== null && !status.ours) {
			saveLink('');
			return;
		}
		nt.setValue(linkTopic, value);
		saveLink(value);
	}
	const subscription = verifiedLink.subscribe(updateLink);
	// Register once before subscribing. A server that already announced a persistent topic
	// may not send another announcement when a member later links or unlinks the robot.
	async function publishLink() {
		try {
			await nt.publish(linkTopic, 'string', { persistent: true });
			canPublishLink = true;
			updateLink();
		} catch {
			if (active) {
				toastManager.add({ type: 'warning', title: 'Couldn’t update the robot link' });
			}
		}
	}
	const cancel = identify(
		nt,
		(robot) => {
			id = robot;
			linkTopic = `${sharingPrefix}link/${robot}`;
			robotAddresses.set((old) => (old[host] === robot ? old : { ...old, [host]: robot }));
			// Do not send cached guest copies until this connection reports its current link.
			liveLink.set(undefined);
			void publishLink();
			nt.subscribe(
				linkTopic,
				{},
				{
					value(name, _type, value) {
						if (active && name === linkTopic && typeof value === 'string' && /^[a-z0-9]{0,64}$/u.test(value)) {
							saveLink(value);
							updateLink();
						}
					},
				},
			);
			robotNetwork.set(nt);
			connectedRobot.set(robot);
			stop = connectSharing(nt, onConnectedChange);
		},
		() => {
			toastManager.add({ type: 'warning', title: 'Couldn’t identify the robot for dashboard sharing' });
		},
		() => onConnectedChange(false),
	);
	return () => {
		active = false;
		cancel();
		subscription.unsubscribe();
		robotNetwork.set(undefined);
		connectedRobot.set(undefined);
		liveLink.set(undefined);
		if (stop) {
			stop();
		} else {
			nt.close();
		}
	};
}
