/// <reference types="node" />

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
