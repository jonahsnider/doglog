import { encode, decode } from '@msgpack/msgpack';
import type { NtListener } from '@/nt/client';
import { connectedRobot, liveLink, robotAddresses, robotLinks } from '@/dashboards/scope';
import { connectSharing } from '@/sharing/nt-sync';
import { toastManager } from '@/components/toast';
import { hello, servicePort, sharingVersion, update } from './api';

let warned = false;

/** Use the normal dashboard and presence handlers over the service socket while NT is unavailable. */
export function directSharing(host: string, changed: (connected: boolean) => void) {
	const address = STUDIO_SYSTEMCORE ? location.host : `${host}:${servicePort}`;
	const socket = new WebSocket(`ws://${address}/api/sharing`);
	socket.binaryType = 'arraybuffer';
	let listener: NtListener | undefined;
	let stop: (() => void) | undefined;
	let closed = false;
	const timeout = setTimeout(() => socket.close(), 5000);
	function send(name: string, value: string | Uint8Array | null) {
		if (socket.readyState === WebSocket.OPEN) {
			socket.send(encode({ name, value }));
		}
	}
	socket.addEventListener('close', () => {
		if (!closed) {
			changed(false);
		}
	});
	socket.addEventListener('message', ({ data }) => {
		if (closed || !(data instanceof ArrayBuffer)) {
			return;
		}
		try {
			const message = decode(new Uint8Array(data));
			if (!stop) {
				clearTimeout(timeout);
				const { robot, link, version } = hello.parse(message);
				if (version !== sharingVersion) {
					if (!warned) {
						warned = true;
						toastManager.add({
							type: 'warning',
							title:
								version > sharingVersion
									? 'Update Studio to share dashboards'
									: 'Update Studio on Systemcore to share dashboards',
						});
					}
					socket.close();
					return;
				}
				if (robot === null) {
					return;
				}
				robotAddresses.set((old) => ({ ...old, [host]: robot }));
				if (link !== null) {
					robotLinks.set((old) => ({ ...old, [robot]: link }));
				}
				liveLink.set(link ?? undefined);
				connectedRobot.set(robot);
				stop = connectSharing(
					{
						isConnected: () => socket.readyState === WebSocket.OPEN,
						onConnectedChange(callback) {
							callback(true);
							return () => {};
						},
						subscribe(_prefix, _options, subscriber) {
							listener = subscriber;
							return () => {
								listener = undefined;
							};
						},
						publish: () => Promise.resolve(),
						setValue(name, value) {
							if (typeof value === 'string' || value instanceof Uint8Array) {
								send(name, value);
							}
						},
						unpublish(name) {
							if (name.includes('/presence/')) {
								send(name, null);
							}
						},
						close: () => socket.close(),
					},
					changed,
				);
				return;
			}
			const { name, value } = update.parse(message);
			if (value === null) {
				listener?.unannounce?.(name);
			} else {
				listener?.value?.(name, typeof value === 'string' ? 'string' : 'raw', value, 0);
			}
		} catch {
			socket.close();
		}
	});
	return () => {
		closed = true;
		clearTimeout(timeout);
		stop?.();
		socket.close();
		connectedRobot.set(undefined);
		liveLink.set(undefined);
	};
}
