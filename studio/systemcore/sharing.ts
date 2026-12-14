import { encode, decode } from '@msgpack/msgpack';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'node:http';
import { sharingVersion, update } from '@/systemcore/api';
import { sharingPrefix } from '@/sharing/topics';
import { sameOrigin } from './server';
import type { Storage } from './storage';

function connect(socket: WebSocket, storage: Storage) {
	const { robot, link } = storage.current();
	const scopes = new Set<string>();
	if (robot !== null) {
		scopes.add(`robot:${robot}`);
		if (link !== null && link !== '') {
			scopes.add(`guest:${link}`);
		}
	}
	const mine = new Set<string>();
	function send(name: string, value: Uint8Array | string | null) {
		if (socket.readyState === WebSocket.OPEN) {
			socket.send(encode({ name, value }));
		}
	}
	function change(scope: string, id: string, bytes: Uint8Array) {
		if (scopes.has(scope)) {
			send(`${sharingPrefix}${scope}/${id}/doc/service`, bytes);
		}
	}
	function presence(name: string, value: string | null) {
		if (!mine.has(name) && scopes.has(name.slice(sharingPrefix.length).split('/')[0] ?? '')) {
			send(name, value);
		}
	}
	const restart = () => socket.close(1000);
	socket.on('error', () => socket.terminate());
	socket.on('close', () => {
		storage.events.off('change', change);
		storage.events.off('identity', restart);
		storage.events.off('presence', presence);
		for (const name of mine) {
			storage.events.emit('presence', name, null, 'web');
		}
	});
	storage.events.on('identity', restart);
	storage.events.on('change', change);
	storage.events.on('presence', presence);
	socket.send(encode({ robot, link, version: sharingVersion }));
	for (const scope of scopes) {
		for (const [id, bytes] of storage.load(scope)) {
			change(scope, id, bytes);
		}
	}
	socket.on('message', (data) => {
		if (socket.readyState !== WebSocket.OPEN || !Buffer.isBuffer(data)) {
			return;
		}
		try {
			const { name, value } = update.parse(decode(data));
			if (!name.startsWith(sharingPrefix)) {
				return;
			}
			const [scope, id, kind, user, session, ...rest] = name.slice(sharingPrefix.length).split('/');
			if (
				scope === undefined ||
				!scopes.has(scope) ||
				id === undefined ||
				!/^(sidebar|[A-Za-z0-9]{16})$/u.test(id) ||
				rest.length > 0
			) {
				return;
			}
			if (kind === 'doc' && value instanceof Uint8Array) {
				storage.merge(scope, id, value);
			} else if (
				kind === 'presence' &&
				user !== undefined &&
				session !== undefined &&
				/^[a-zA-Z0-9]+$/u.test(user) &&
				/^[a-zA-Z0-9]{16}$/u.test(session)
			) {
				if (value === null) {
					if (!mine.delete(name)) {
						return;
					}
				} else if (typeof value === 'string' && value.length <= 16384) {
					mine.add(name);
				} else {
					return;
				}
				storage.events.emit('presence', name, value, 'web');
			}
		} catch {
			socket.close(1007);
		}
	});
}

export function serveSharing(server: Server, storage: Storage) {
	const sockets = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
	server.on('upgrade', (req, socket, head) => {
		const origin = req.headers.origin;
		const desktop =
			origin === 'tauri://localhost' || origin === 'https://tauri.localhost' || origin === 'http://tauri.localhost';
		if (req.url !== '/api/sharing' || (!desktop && !sameOrigin(req))) {
			socket.destroy();
			return;
		}
		sockets.handleUpgrade(req, socket, head, (client) => connect(client, storage));
	});
}
