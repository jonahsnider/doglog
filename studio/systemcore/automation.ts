import { createHash, createHmac, randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { installPolyfill } from 'werift/polyfill/dom';
import * as z from 'zod';
import type { Id } from '../../cloud/convex/_generated/dataModel';
import { openLocalNt } from '@/nt/local';
import type { NtClient } from '@/nt/client';
import { identify, createPublisher, sharingPrefix } from '@/sharing/protocol';
import { provisionTopic, rsa } from '@/systemcore/provision';
import type { Roots } from './logs';

import type { CloudStatus } from '@/systemcore/api';
import { connectCloud } from './cloud';
async function installation(path: string) {
	if (!existsSync(path)) {
		const keys = await crypto.subtle.generateKey(
			{ ...rsa, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
			true,
			['encrypt', 'decrypt'],
		);
		const key = await crypto.subtle.exportKey('pkcs8', keys.privateKey);
		const publicKey = await crypto.subtle.exportKey('spki', keys.publicKey);
		writeFileSync(
			`${path}.tmp`,
			JSON.stringify({
				secret: randomBytes(32).toString('hex'),
				privateKey: Buffer.from(key).toString('base64'),
				key: Buffer.from(publicKey).toString('base64'),
			}),
			{ mode: 0o600 },
		);
		renameSync(`${path}.tmp`, path);
	}
	const saved = z
		.object({ secret: z.string(), privateKey: z.string(), key: z.string() })
		.parse(JSON.parse(readFileSync(path, 'utf8')));
	const privateKey = await crypto.subtle.importKey('pkcs8', Buffer.from(saved.privateKey, 'base64'), rsa, false, [
		'decrypt',
	]);
	return { ...saved, privateKey };
}

// WPILib packs enabled in bit 58 and FMS attached in bit 60. Require a new
// disabled interval after every disconnect, field session or invalid value.
export function controlState() {
	let safe = false;
	let since = Infinity;
	return {
		set(word: unknown) {
			safe = word instanceof Uint8Array && word.length === 8 && (word[7]! & 0x10) === 0;
			if (!safe || !(word instanceof Uint8Array) || (word[7]! & 4) !== 0) {
				since = Infinity;
			} else if (since === Infinity) {
				since = performance.now();
			}
		},
		relay: () => safe,
		uploads: () => safe && performance.now() - since >= 10000,
	};
}

const waiting = (): CloudStatus => ({ state: 'waiting' });
export async function automate(port: number, roots: Roots, path: string, statusPath: string) {
	installPolyfill({
		mediaRegister: [],
		polyfills: { window: false, windowEvents: false, mediaDevices: false, userAgent: false },
	});
	const device = await installation(`${path}.key`);
	const db = new DatabaseSync(`${path}.uploads`);
	const control = controlState();
	let status: () => CloudStatus = waiting;
	let previous = '';
	setInterval(() => {
		const next = JSON.stringify(status());
		if (next !== previous) {
			writeFileSync(`${statusPath}.tmp`, next, { mode: 0o600 });
			renameSync(`${statusPath}.tmp`, statusPath);
			previous = next;
		}
	}, 1000);
	function connect() {
		const nt = openLocalNt('127.0.0.1', port);
		let cloud: ReturnType<typeof connectCloud> | undefined;
		let stopOffer: (() => void) | undefined;
		let current: string | undefined;
		let closed = false;
		function disconnect() {
			if (closed) {
				return;
			}
			closed = true;
			status = waiting;
			control.set(null);
			cloud?.close();
			stopOffer?.();
			cancel();
			nt.close();
			setTimeout(connect, 3000);
		}
		const cancel = identify(
			nt,
			(robot) => {
				status = () => ({ state: 'unlinked' });
				const identity = `${sharingPrefix}identity`;
				nt.subscribe(
					identity,
					{},
					{
						unannounce(name) {
							if (name === identity) {
								disconnect();
							}
						},
						properties(name, update) {
							if (name === identity && ('robotId' in update || 'persistent' in update)) {
								disconnect();
							}
						},
					},
				);
				const topic = `${sharingPrefix}link/${robot}`;
				nt.subscribe(
					topic,
					{},
					{
						value(name, _, value) {
							if (name !== topic || typeof value !== 'string' || value === current) {
								return;
							}
							current = value;
							stopOffer?.();
							cloud?.close();
							cloud = undefined;
							status = () => ({ state: 'unlinked' });
							if (!validLink(value)) {
								return;
							}
							status = () => ({ state: 'setup' });
							const token = createHmac('sha256', device.secret).update(`${robot}:${value}`).digest('hex');
							const hash = createHash('sha256').update(token).digest('hex');
							const prefix = `${provisionTopic(robot) + value}/`;
							const publisher = createPublisher(nt, `${prefix}offer`, 'string');
							publisher.set(JSON.stringify({ key: device.key, hash }));
							const unsubscribe = nt.subscribe(
								`${prefix}activate`,
								{},
								{
									value(key, _type, activation) {
										if (key === `${prefix}activate` && activation === hash && !cloud) {
											cloud = connectCloud(robot, value, token, device, port, roots, db, control);
											status = cloud.status;
										}
									},
								},
							);
							stopOffer = () => {
								publisher.close();
								unsubscribe();
							};
						},
						unannounce(name) {
							if (name === topic) {
								disconnect();
							}
						},
					},
				);
				nt.onConnectedChange((online) => {
					if (!online) {
						disconnect();
					}
				});
			},
			disconnect,
			disconnect,
		);
		watchControl(nt, (word) => {
			control.set(word);
			cloud?.tick();
		});
	}
	connect();
}
function watchControl(nt: NtClient, set: (word: unknown) => void) {
	const topic = '/DriverStation/ControlWord';
	nt.subscribe(
		topic,
		{ all: true, periodic: 0.02 },
		{
			value(name, _, value) {
				if (name === topic) {
					set(value);
				}
			},
			unannounce(name) {
				if (name === topic) {
					set(null);
				}
			},
		},
	);
}

function validLink(value: string): value is Id<'robotLinks'> {
	return /^[a-z0-9]{1,64}$/u.test(value);
}
