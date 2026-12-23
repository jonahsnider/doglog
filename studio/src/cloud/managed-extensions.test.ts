import { strToU8, zipSync } from 'fflate';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import { expect, test } from 'vite-plus/test';
import { prepareManagedUpdate } from './managed-extensions';

const manifest = {
	id: 'example',
	name: 'Sample',
	version: '1.0.0',
	studioVersion: '2026.7.0',
	widgets: [{ id: 'wheel', name: 'Wheel', entry: 'wheel.html' }],
};
const archive = new Uint8Array(
	zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'wheel.html': strToU8('<main></main>') }),
);
const release = {
	...manifest,
	updatedAt: 0,
	hash: uint8ArrayToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', archive))),
};

const fetchBytes = () => Promise.resolve(archive);

test('a managed update keeps the working version and retries only transient failures', async () => {
	const { installed } = await prepareManagedUpdate(release, undefined, fetchBytes);
	expect(installed?.manifest).toEqual(manifest);
	const next = { ...release, version: '2.0.0', hash: 'different' };
	const future = await prepareManagedUpdate({ ...next, studioVersion: '2099.1.0' }, installed, fetchBytes);
	expect(future.installed).toBe(installed);
	expect(future.issue).toContain('2099.1.0');
	const corrupt = await prepareManagedUpdate(next, installed, fetchBytes);
	expect(corrupt.installed).toBe(installed);
	expect(corrupt.issue).toContain('integrity');
	expect(corrupt.retry).toBeUndefined();
	const offline = await prepareManagedUpdate(next, installed, () => Promise.reject(new Error('Offline')));
	expect(offline.installed).toBe(installed);
	expect(offline.retry).toBe(true);
	const rollback = await prepareManagedUpdate(release, installed, fetchBytes);
	expect(rollback.installed).toBe(installed);
	expect(rollback.issue).toBeUndefined();
});
