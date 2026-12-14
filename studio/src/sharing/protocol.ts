import * as z from 'zod';
import type { NtClient } from '@/nt/client';
import { sharingPrefix } from './topics';
export { sharingPrefix };

const identity = `${sharingPrefix}identity`;

/** NT keeps the first publisher's initial properties, even if several peers initialize the robot together. */
export function identify(nt: NtClient, ready: (robot: string) => void, fail: () => void, disconnected: () => void) {
	let active = true;
	let started = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let id: string | undefined;
	let published = false;
	function finish() {
		if (!active || !published || id === undefined) {
			return;
		}
		cancel();
		nt.setValue(identity, id);
		ready(id);
	}
	function cancel() {
		active = false;
		clearTimeout(timer);
	}
	function failed() {
		if (!active) {
			return;
		}
		cancel();
		fail();
	}
	async function publish() {
		try {
			await nt.publish(identity, 'string', { persistent: true, robotId: crypto.randomUUID() });
		} catch {
			failed();
			return;
		}
		published = true;
		finish();
	}
	nt.onConnectedChange((connected) => {
		if (!active) {
			return;
		}
		if (!connected) {
			if (started) {
				disconnected();
			}
			return;
		}
		if (started) {
			return;
		}
		started = true;
		timer = setTimeout(failed, 5000);
		void publish();
		nt.subscribe(
			identity,
			{},
			{
				announce(topic) {
					if (!active || topic.name !== identity) {
						return;
					}
					const result = z.uuid().safeParse(topic.properties['robotId']);
					if (!result.success || topic.type !== 'string' || topic.properties['persistent'] !== true) {
						failed();
						return;
					}
					id = result.data;
					finish();
				},
			},
		);
	});
	return cancel;
}

const publishRetryDelay = 1000;

/** The topic `name`, published by this session. Values set before the server accepts it are sent once it does. */
export function createPublisher(
	nt: Pick<NtClient, 'publish' | 'unpublish' | 'setValue' | 'isConnected'>,
	name: string,
	kind: 'raw' | 'string',
) {
	let published = false;
	let closed = false;
	let pending: string | Uint8Array | undefined;
	let retryTimer: ReturnType<typeof setTimeout> | undefined;
	const close = () => {
		closed = true;
		clearTimeout(retryTimer);
		if (published) {
			nt.unpublish(name);
		}
	};
	const publish = async () => {
		if (!nt.isConnected()) {
			return;
		}
		try {
			await nt.publish(name, kind);
		} catch {
			// A missed announcement must not strand the latest value. Disconnect disposes this publisher.
			if (!closed) {
				retryTimer = setTimeout(() => void publish(), publishRetryDelay);
			}
			return;
		}
		published = true;
		if (closed) {
			close();
		} else if (pending !== undefined) {
			nt.setValue(name, pending);
		}
	};
	void publish();

	return {
		set(value: string | Uint8Array) {
			if (published) {
				nt.setValue(name, value);
			} else {
				pending = value;
			}
		},
		close,
	};
}
