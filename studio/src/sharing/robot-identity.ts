import * as z from 'zod';
import { toastManager } from '@/components/toast';
import { liveLink, connectedRobot, robotAddresses, robotLinks, verifiedLink } from '@/dashboards/scope';
import { studioTopicPrefix } from '@/data/samples';
import type { NtClient } from '@/nt/client';
import { connectSharing } from './nt-sync';

const identity = `${studioTopicPrefix}v2/identity`;

/** NT keeps the first publisher's initial properties, even if several peers initialize the robot together. */
export function identifyRobot(nt: NtClient, host: string, onConnectedChange: (connected: boolean) => void) {
	let active = true;
	let started = false;
	let stop: (() => void) | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let id: string | undefined;
	let published = false;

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
	function fail() {
		if (!active || stop) {
			return;
		}
		active = false;
		toastManager.add({ type: 'warning', title: 'Couldn’t identify the robot for dashboard sharing' });
	}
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
	function ready() {
		if (!active || id === undefined || !published || stop) {
			return;
		}
		clearTimeout(timer);
		nt.setValue(identity, id);

		const robot = id;
		linkTopic = `${studioTopicPrefix}v2/link/${robot}`;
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
		connectedRobot.set(robot);
		stop = connectSharing(nt, onConnectedChange);
	}
	nt.onConnectedChange((connected) => {
		if (!connected) {
			if (started && !stop) {
				onConnectedChange(false);
			}
			return;
		}
		if (started) {
			return;
		}
		started = true;
		timer = setTimeout(fail, 5000);
		void publishIdentity();
		nt.subscribe(
			identity,
			{},
			{
				announce(topic) {
					if (topic.name !== identity) {
						return;
					}
					const result = z.uuid().safeParse(topic.properties['robotId']);
					if (!result.success || topic.type !== 'string' || topic.properties['persistent'] !== true) {
						fail();
						return;
					}
					id = result.data;
					ready();
				},
			},
		);
		async function publishIdentity() {
			try {
				await nt.publish(identity, 'string', { persistent: true, robotId: crypto.randomUUID() });
				published = true;
				ready();
			} catch {
				fail();
			}
		}
	});
	return () => {
		active = false;
		clearTimeout(timer);
		subscription.unsubscribe();
		connectedRobot.set(undefined);
		liveLink.set(undefined);
		if (stop) {
			stop();
		} else {
			nt.close();
		}
	};
}
