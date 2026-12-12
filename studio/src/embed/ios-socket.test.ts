/// <reference types="node" />

import { Buffer } from 'node:buffer';
import { decode, encode } from '@msgpack/msgpack';
import { expect, test, vi } from 'vite-plus/test';
import * as z from 'zod';
import { openLocalNt } from '@/nt/local';
import { installSocket, socketEvents } from './ios-socket';

test('a native socket batch synchronizes the NT clock and delivers announced samples in order', async () => {
	const requests: { action: string; id: number; data: string; binary: boolean }[] = [];
	// oxlint-disable-next-line landmines/no-test-doubles -- Node has no native script message handler
	vi.stubGlobal('webkit', {
		messageHandlers: { ntSocket: { postMessage: (request: (typeof requests)[number]) => requests.push(request) } },
	});
	// oxlint-disable-next-line landmines/no-test-doubles -- Restore the original constructor after installSocket
	vi.stubGlobal('WebSocket', WebSocket);
	installSocket();
	const client = openLocalNt('127.0.0.1');
	try {
		const samples: unknown[][] = [];
		client.subscribe(
			'/',
			{},
			{
				value(...args) {
					samples.push(args);
				},
			},
		);
		await Promise.resolve();
		const { id } = requests[0]!;
		socketEvents([{ id, type: 'open', data: 'v4.1.networktables.first.wpi.edu', binary: false }]);
		const ping = requests.find((request) => request.binary)!;
		const frame = z.array(z.number()).parse(decode(Buffer.from(ping.data, 'base64')));
		socketEvents([
			{ id, type: 'message', binary: true, data: Buffer.from(encode([-1, 100, 2, frame[3]])).toString('base64') },
			{
				id,
				type: 'message',
				binary: false,
				data: JSON.stringify([
					{ method: 'announce', params: { name: '/Speed', id: 5, type: 'double', properties: {} } },
				]),
			},
			{ id, type: 'message', binary: true, data: Buffer.from(encode([5, 150, 1, 3.25])).toString('base64') },
		]);
		expect(client.isConnected()).toBe(true);
		expect(samples).toEqual([['/Speed', 'double', 3.25, 150]]);
		socketEvents([
			{ id, type: 'close', binary: false, data: '' },
			{ id, type: 'message', binary: true, data: Buffer.from(encode([5, 200, 1, 10])).toString('base64') },
		]);
		expect(client.isConnected()).toBe(false);
		expect(samples).toHaveLength(1);
	} finally {
		client.close();
		vi.unstubAllGlobals();
	}
});
