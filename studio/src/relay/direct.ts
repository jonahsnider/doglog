import { createAtom } from '@tanstack/store';
import type { NtClient } from '@/nt/client';
import { sharingPrefix } from '@/sharing/topics';

export const directRobot = createAtom<{ host: string; robotId: string } | undefined>(undefined);

const clear = () => directRobot.set(undefined);
/** Use the identity on the actual live socket. Dashboard sharing can follow a different target. */
export function trackDirectRobot(nt: NtClient, host: string) {
	const identity = `${sharingPrefix}identity`;

	const unsubscribe = nt.subscribe(
		identity,
		{},
		{
			announce(topic) {
				if (topic.name !== identity) {
					return;
				}
				const robotId = topic.properties['robotId'];
				if (topic.type === 'string' && topic.properties['persistent'] === true && typeof robotId === 'string') {
					directRobot.set({ host, robotId });
				} else {
					clear();
				}
			},
			unannounce(name) {
				if (name === identity) {
					clear();
				}
			},
			properties(name, update) {
				if (name === identity && ('robotId' in update || 'persistent' in update)) {
					clear();
				}
			},
		},
	);
	const stop = nt.onConnectedChange((connected) => {
		if (!connected) {
			clear();
		}
	});
	return () => {
		stop();
		unsubscribe();
		clear();
	};
}
