import type { NtClient } from '@/nt/client';
import { createPublisher, identify, sharingPrefix } from '@/sharing/protocol';
import type { Storage } from './storage';

function share(nt: NtClient, storage: Storage, scope: string) {
	const prefix = `${sharingPrefix}${scope}/`;
	const session = crypto.randomUUID();
	const publishers = new Map<string, ReturnType<typeof createPublisher>>();
	function send(id: string, bytes: Uint8Array) {
		let publisher = publishers.get(id);
		if (!publisher) {
			publisher = createPublisher(nt, `${prefix}${id}/doc/${session}`, 'raw');
			publishers.set(id, publisher);
		}
		publisher.set(bytes);
	}
	for (const [id, bytes] of storage.load(scope)) {
		send(id, bytes);
	}
	function changed(target: string, id: string, bytes: Uint8Array) {
		if (target === scope) {
			send(id, bytes);
		}
	}
	storage.events.on('change', changed);
	const local = new Map<string, ReturnType<typeof createPublisher>>();
	const remote = new Set<string>();
	function presence(name: string, value: string | null, source: 'nt' | 'web') {
		if (source !== 'web' || !name.startsWith(prefix)) {
			return;
		}
		if (value === null) {
			local.get(name)?.close();
			local.delete(name);
			return;
		}
		const publisher = local.get(name) ?? createPublisher(nt, name, 'string');
		local.set(name, publisher);
		publisher.set(value);
	}
	storage.events.on('presence', presence);
	const unsubscribe = nt.subscribe(
		prefix,
		{},
		{
			unannounce(name) {
				if (remote.delete(name)) {
					storage.events.emit('presence', name, null, 'nt');
				}
			},
			value(name, type, value) {
				if (typeof value === 'string' && name.includes('/presence/') && !local.has(name)) {
					remote.add(name);
					storage.events.emit('presence', name, value, 'nt');
					return;
				}

				if (type !== 'raw' || !(value instanceof Uint8Array)) {
					return;
				}
				const match = /^(sidebar|[a-zA-Z0-9]{16})\/doc\/([^/]+)$/u.exec(name.slice(prefix.length));
				const id = match?.[1];
				if (id === undefined || match?.[2] === session) {
					return;
				}
				try {
					storage.merge(scope, id, value);
				} catch (error) {
					process.emitWarning(`Could not store shared dashboard ${id}: ${String(error)}`);
				}
			},
		},
	);
	return () => {
		unsubscribe();
		storage.events.off('change', changed);
		storage.events.off('presence', presence);
		for (const name of remote) {
			storage.events.emit('presence', name, null, 'nt');
		}
		for (const publisher of local.values()) {
			publisher.close();
		}
		for (const publisher of publishers.values()) {
			publisher.close();
		}
	};
}

/** A new connection must confirm both the robot and link before any cached guest data is sent. */
export function connectPeer(nt: NtClient, storage: Storage, reconnect: () => void) {
	let stopRobot: (() => void) | undefined;
	let stopGuest: (() => void) | undefined;
	let link: string | undefined;
	const cancel = identify(
		nt,
		(robot) => {
			storage.identify(robot);
			stopRobot = share(nt, storage, `robot:${robot}`);
			const topic = `${sharingPrefix}link/${robot}`;
			nt.subscribe(
				topic,
				{},
				{
					value(name, type, value) {
						if (
							name !== topic ||
							type !== 'string' ||
							typeof value !== 'string' ||
							!/^[a-z0-9]{0,64}$/u.test(value) ||
							link === value
						) {
							return;
						}
						stopGuest?.();
						link = value;
						storage.setLink(robot, value);
						stopGuest = value === '' ? undefined : share(nt, storage, `guest:${value}`);
					},
				},
			);
			nt.onConnectedChange((connected) => {
				if (!connected) {
					reconnect();
				}
			});
		},
		reconnect,
		reconnect,
	);
	return () => {
		cancel();
		stopGuest?.();
		stopRobot?.();
		nt.close();
	};
}
