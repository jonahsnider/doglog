import { expect, test } from 'vite-plus/test';
import { sha256 } from '@/three/cloud-robots';
import { createTeamSecret, plainCodec, secretCodec } from './team-secret';
import { checkRevision, extensionKey, extensionPurpose, readCloudExtension } from './cloud-extensions';

await import('@/storage/client');

test('encrypted extension metadata identifies one team, manifest and revision', async () => {
	const codec = await secretCodec('team', createTeamSecret(), 1);
	const key = await extensionKey('team', 'example');
	const revision = 'new';
	const bytes = new Uint8Array([1, 2, 3]);
	const hash = await sha256(bytes.buffer);
	const metadata = new TextEncoder().encode(JSON.stringify({ id: 'example', hash }));
	const { iv, data } = await codec.encode(extensionPurpose(key, revision), metadata);
	const row = { key, revision, iv: iv!, data };
	const cached = [{ id: 'example', revision: 'old', hash, bytes }];
	const item = await readCloudExtension('team', codec, row, cached);
	expect(item?.bytes).toBe(bytes);
	expect(item?.revision).toBe(revision);
	await expect(readCloudExtension('other', codec, row, cached)).resolves.toBeUndefined();
	await expect(readCloudExtension('team', codec, { ...row, revision: 'old' }, cached)).rejects.toMatchObject({
		name: 'OperationError',
	});
});

test('an offline device cannot use cached code for a different package hash', async () => {
	const codec = plainCodec(0);
	const key = await extensionKey('team', 'example');
	const bytes = new Uint8Array([1, 2, 3]);
	const hash = await sha256(new Uint8Array([4, 5, 6]).buffer);
	const data = new TextEncoder().encode(JSON.stringify({ id: 'example', hash })).buffer;
	const row = { key, revision: 'new', iv: null, data };
	const cached = [{ id: 'example', revision: 'old', hash: await sha256(bytes.buffer), bytes }];
	const item = await readCloudExtension('team', codec, row, cached);
	expect(item).toEqual({ id: 'example', hash, revision: 'new' });
});

test('a confirmation applies only to the membership and revision originally displayed', () => {
	const expected = { membershipId: 'first', revision: 'original' };
	expect(() => checkRevision(expected, 'first', 'original')).not.toThrow();
	expect(() => checkRevision(expected, 'first', 'new')).toThrow('changed');
	expect(() => checkRevision(expected, 'second', 'original')).toThrow('changed');
	expect(() => checkRevision({ ...expected, revision: null }, 'first', 'new')).toThrow('changed');
});
