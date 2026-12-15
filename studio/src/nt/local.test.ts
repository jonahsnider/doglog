/// <reference types="node" />

import { decode } from '@msgpack/msgpack';
import { once } from 'node:events';
import { expect, test } from 'vite-plus/test';
import { WebSocketServer } from 'ws';
import * as z from 'zod';
import type { NtTopic } from '@/nt/client';
import { openLocalNt } from '@/nt/local';

test('topics with custom type strings are announced with the rest of their frame', async () => {
	const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
	await once(server, 'listening');
	const { port } = z.object({ port: z.number() }).parse(server.address());
	server.on('connection', (socket) => {
		socket.send(
			JSON.stringify([
				{ method: 'announce', params: { name: '/Custom', id: 1, type: 'vendor.custom', properties: {} } },
				{ method: 'announce', params: { name: '/Speed', id: 2, type: 'double', properties: { unit: 'm/s' } } },
			]),
		);
	});

	const client = openLocalNt('127.0.0.1', port);
	const announced: NtTopic[] = [];
	try {
		await new Promise<void>((resolve) => {
			client.subscribe(
				'/',
				{},
				{
					announce: (topic) => {
						announced.push(topic);
						// The frame's announcements are handled together, before the test continues
						resolve();
					},
				},
			);
		});
		expect(announced.map(({ name, type }) => [name, type])).toEqual([
			['/Custom', 'vendor.custom'],
			['/Speed', 'double'],
		]);
	} finally {
		client.close();
		server.close();
	}
});

test('a forwarded NT4 connection uses the proxy path and port before the client name', async () => {
	const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
	await once(server, 'listening');
	const { port } = z.object({ port: z.number() }).parse(server.address());
	const path = new Promise<string | undefined>((resolve) => {
		server.once('connection', (_, request) => resolve(request.url));
	});
	const client = openLocalNt(`ws://127.0.0.1:${port}/sandbox`);
	try {
		expect(await path).toMatch(/^\/sandbox\/nt\/[^/]+$/u);
	} finally {
		client.close();
		server.close();
	}
});

function capturePublication(server: WebSocketServer, name: string) {
	const frames: unknown[] = [];
	return new Promise<unknown[]>((resolve) => {
		server.once('connection', (socket) => {
			let announced = false;
			socket.on('message', (data, binary) => {
				const bytes = z.instanceof(Buffer).parse(data);
				if (binary) {
					const frame = decode(bytes);
					if (Array.isArray(frame) && frame[0] === -1) {
						// Reply to clock sync before announcing the topic so the client can send values.
						socket.send(bytes);
						if (announced) {
							return;
						}
						announced = true;
						socket.send(
							JSON.stringify([{ method: 'announce', params: { name, id: 7, type: 'double', properties: {} } }]),
						);
					} else {
						frames.push(frame);
					}
					return;
				}
				for (const message of z.array(z.looseObject({ method: z.string() })).parse(JSON.parse(bytes.toString()))) {
					if (message.method === 'publish' || message.method === 'unpublish') {
						frames.push(message);
					}
					if (message.method === 'unpublish') {
						resolve(frames);
					}
				}
			});
		});
	});
}

test('writes a tunable when the server announces it only once', async () => {
	const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
	await once(server, 'listening');
	const { port } = z.object({ port: z.number() }).parse(server.address());
	const name = '/Tuning/Drive/kP';
	const finished = capturePublication(server, name);
	const client = openLocalNt('127.0.0.1', port);
	try {
		await new Promise<void>((resolve) => {
			client.subscribe('/', {}, { announce: () => resolve() });
		});
		await client.publish(name, 'double');
		client.setValue(name, 0.5);
		client.unpublish(name);
		const frames = await finished;
		const { pubuid } = z.object({ params: z.object({ pubuid: z.number() }) }).parse(frames[0]).params;
		expect(frames).toMatchObject([
			{ method: 'publish', params: { name, type: 'double', pubuid } },
			[pubuid, expect.any(Number), 1, 0.5],
			{ method: 'unpublish', params: { pubuid } },
		]);
	} finally {
		client.close();
		server.close();
	}
});
