// oxlint-disable landmines/no-test-doubles -- Node has no location or IndexedDB.
import { setTimeout } from 'node:timers/promises';
import type * as idb from 'idb-keyval';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import { strToU8, zipSync } from 'fflate';
import { expect, test, vi } from 'vite-plus/test';
import { teamParserExtensions, parserExtensions } from './log-parsers';
import { setManagedEnabled } from '@/cloud/managed-extensions';
import { canRun, getExtensions, startExtensions, setExtensionsDisabled } from './manager';

vi.mock('@/cloud/session', async () => {
	const { createAtom } = await import('@tanstack/store');
	return { cloudSessionStore: createAtom({ membershipId: 'mine' }) };
});
let closed: idb.UseStore | undefined;
vi.mock('idb-keyval', async (importOriginal) => ({
	...(await importOriginal<typeof idb>()),
	entries(store: idb.UseStore) {
		closed ??= store;
		if (store === closed) {
			return Promise.reject(new DOMException('The connection was closed.', 'AbortError'));
		}
		return Promise.resolve([]);
	},
	get: async (key: string) => {
		const managed = key === 'installed';
		await setTimeout(0);
		const manifest = {
			id: 'org.team581.drive',
			name: 'Drive',
			version: '1.0.0',
			studioVersion: '2026.7.0',
			logParsers: [
				{ id: 'drive', name: 'Drive', extensions: [managed ? '.custom' : '.csv'], entrypoint: './drive.js' },
			],
		};
		const bytes = zipSync({
			'manifest.json': strToU8(JSON.stringify(manifest)),
			'drive.js': strToU8('export default {}'),
		});
		if (managed) {
			const hash = uint8ArrayToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))));
			const release = { ...manifest, hash };
			return {
				membershipId: 'mine',
				studioVersion: STUDIO_VERSION,
				packages: [{ release, installed: { release, bytes } }],
			};
		}
		return { membershipId: 'mine', items: [{ id: manifest.id, revision: 'cached', bytes }] };
	},
}));

await import('@/cloud/cloud-extensions');

test('startup retries an aborted read and restores cached team and managed parsers offline', async () => {
	vi.stubGlobal('location', { search: '', pathname: '/' });
	try {
		await startExtensions();
		expect(getExtensions().map((item) => item.source)).toEqual(['managed', 'team']);
		expect(parserExtensions()).toEqual(['.custom']);
		expect(teamParserExtensions()).toEqual(['.custom', '.csv']);
		setManagedEnabled('org.team581.drive', false);
		expect(parserExtensions()).toEqual(['.csv']);
		expect(canRun(getExtensions()[0]!)).toBe(false);
		setManagedEnabled('org.team581.drive', true);
		expect(parserExtensions()).toEqual(['.custom']);
		// A team parser already reading a file can finish after the managed copy takes priority.
		expect(canRun(getExtensions()[1]!)).toBe(true);
		setExtensionsDisabled(true);
		expect(canRun(getExtensions()[1]!)).toBe(false);
	} finally {
		setExtensionsDisabled(false);
		vi.unstubAllGlobals();
	}
});
