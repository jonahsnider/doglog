import formats from '../test-fixtures/log-formats.json';
import { changeLog, listLogs } from './logs';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, symlinkSync, utimesSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { join } from 'node:path';
import { expect, test } from 'vite-plus/test';
import { createStudioServer } from './server';

test('file operations stay inside the log directory and respect revisions and robot state', async () => {
	const dir = mkdtempSync(join(tmpdir(), 'studio-'));
	const path = join(dir, 'drive.wpilog');
	writeFileSync(path, 'run');
	utimesSync(path, 1, 1);
	writeFileSync(join(dir, 'other.wpilog'), 'other');
	writeFileSync(join(dir, 'private.txt'), 'private');
	symlinkSync('private.txt', join(dir, 'link.wpilog'));
	let paused = 0;
	const roots = new Map([['Internal', dir]]);
	const statusPath = join(dir, 'cloud.json');
	const server = createStudioServer(dir, roots, () => paused, statusPath);
	try {
		server.listen(0, '127.0.0.1');
		await once(server, 'listening');
		const address = server.address();
		assert.ok(address !== null);
		assert.ok(typeof address !== 'string');
		const base = `http://127.0.0.1:${address.port}/api/`;
		const status = { state: 'connected', team: 'Practice', relay: 'available', uploads: 'paused' };
		writeFileSync(statusPath, JSON.stringify({ ...status, token: 'private' }));
		expect(await (await fetch(`${base}cloud`)).json()).toEqual(status);
		expect((await fetch(`${base}cloud`, { headers: { origin: 'https://example.org' } })).status).toBe(403);
		const list = () => listLogs(roots).files;
		const files = list();
		expect(await (await fetch(`${base}logs`)).json()).toMatchObject({ files, paused: false });
		expect(files.map((f) => f.name).toSorted()).toEqual(['drive.wpilog', 'other.wpilog']);
		const file = files.find((f) => f.name === 'drive.wpilog')!;
		const change = (items: unknown[], next: string | null, origin = new URL(base).origin) =>
			fetch(`${base}logs`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json', origin },
				body: JSON.stringify({ files: items, next }),
			});
		expect((await change([file], null, 'https://example.org')).status).toBe(403);
		expect(await (await change([file], '../outside.wpilog')).json()).toEqual([file.name]);
		expect(await (await change([file], 'other.wpilog')).json()).toEqual([file.name]);
		paused = 100;
		expect(await (await fetch(`${base}paused`)).json()).toBe(true);
		expect((await change([file], null)).status).toBe(423);
		paused = 0;
		appendFileSync(path, ' two');
		utimesSync(path, 1, 1);
		expect(await (await change([file], null)).json()).toEqual([file.name]);
		const { volume, name, revision } = file;
		const response = await fetch(`${base}log?${new URLSearchParams({ volume, name, revision })}`);
		expect(await response.text()).toBe('run two');
		const updated = list().find((f) => f.name === name)!;
		expect(await (await change([updated], 'test.wpilog')).json()).toEqual([]);
		expect(await (await change(list(), null)).json()).toEqual(['other.wpilog']);
		expect(list().map((f) => f.name)).toEqual(['other.wpilog']);
		mkdirSync(join(dir, 'run'));
		writeFileSync(join(dir, 'run', 'signal.hoot'), 'can');
		symlinkSync('run', join(dir, 'alias'));
		const signal = list().find((f) => f.name === 'signal.hoot')!;
		expect(signal.volume).toBe('Internal/run');
		const params = new URLSearchParams({ volume: signal.volume, name: signal.name, revision: signal.revision });
		expect(await (await fetch(`${base}log?${params}`)).text()).toBe('can');
		params.set('volume', 'Internal/alias');
		expect((await fetch(`${base}log?${params}`)).status).toBe(409);
	} finally {
		server.closeAllConnections();
		server.close();
		rmSync(dir, { recursive: true });
	}
});

test('Systemcore lists built-in log formats and keeps compound extensions on rename', () => {
	const dir = mkdtempSync(join(tmpdir(), 'studio-'));
	const roots = new Map([['USB', dir]]);
	try {
		for (const name of [...formats.valid, ...formats.invalid]) {
			writeFileSync(join(dir, name), 'log');
			utimesSync(join(dir, name), 1, 1);
		}
		const files = listLogs(roots).files;
		expect(files.map((file) => file.name).toSorted()).toEqual(formats.valid.toSorted());
		const { volume, name, revision } = files.find((file) => file.name.endsWith('.2.wpilog.zst'))!;
		expect(() => changeLog(roots, volume, name, revision, 'other.zst')).toThrow('Invalid name');
		changeLog(roots, volume, name, revision, 'other.wpilog.zst');
		expect(listLogs(roots).files.some((file) => file.name === 'other.wpilog.zst')).toBe(true);
	} finally {
		rmSync(dir, { recursive: true });
	}
});
