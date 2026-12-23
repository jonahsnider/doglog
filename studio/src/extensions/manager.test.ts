// oxlint-disable landmines/no-test-doubles -- Node has no location or IndexedDB.
import { setTimeout } from 'node:timers/promises';
import type * as idb from 'idb-keyval';
import { strToU8, zipSync } from 'fflate';
import { expect, test, vi } from 'vite-plus/test';
import { getExtensions, startExtensions } from './manager';

vi.mock('@/cloud/session', async () => {
	const { createAtom } = await import('@tanstack/store');
	return { cloudSessionStore: createAtom({ membershipId: 'mine' }) };
});
vi.mock('idb-keyval', async (importOriginal) => ({
	...(await importOriginal<typeof idb>()),
	entries: () => Promise.resolve([]),
	get: async () => {
		await setTimeout(0);
		const manifest = {
			id: 'org.team581.drive',
			name: 'Drive',
			version: '1.0.0',
			studioVersion: '2026.7.0',
			logParsers: [{ id: 'drive', name: 'Drive', extensions: ['.csv'], entrypoint: './drive.js' }],
		};
		const bytes = zipSync({
			'manifest.json': strToU8(JSON.stringify(manifest)),
			'drive.js': strToU8('export default {}'),
		});
		return { membershipId: 'mine', items: [{ id: manifest.id, revision: 'cached', bytes }] };
	},
}));

test('startup makes cached team parsers available offline', async () => {
	vi.stubGlobal('location', { search: '', pathname: '/' });
	try {
		await startExtensions();
		expect(getExtensions()).toMatchObject([{ source: 'team', manifest: { logParsers: [{ id: 'drive' }] } }]);
	} finally {
		vi.unstubAllGlobals();
	}
});
