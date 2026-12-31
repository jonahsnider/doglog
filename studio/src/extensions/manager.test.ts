// oxlint-disable landmines/no-test-doubles -- Node has no location or IndexedDB.
import { setTimeout } from 'node:timers/promises';
import type { ConvexReactClient } from 'convex/react';
import type * as idb from 'idb-keyval';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import { strToU8, zipSync } from 'fflate';
import { expect, test, vi } from 'vite-plus/test';
import { teamParserExtensions, parserExtensions } from './log-parsers';
import { setManagedEnabled, startManagedSync } from '@/cloud/managed-extensions';
import { cloudSessionStore } from '@/cloud/session';
import { toastManager } from '@/components/toast';
import { canRun, getExtensions, startExtensions, setExtensionsDisabled } from './manager';
import { startUpdateToasts } from './update-toast';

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
	set: () => Promise.resolve(),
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

async function managedRelease(id: string, version: string) {
	const manifest = {
		id,
		name: id,
		version,
		studioVersion: '2026.7.0',
		widgets: [{ id: 'wheel', name: 'Wheel', entry: 'wheel.html' }],
	};
	const bytes = new Uint8Array(
		zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)), 'wheel.html': strToU8('<main></main>') }),
	);
	const hash = uint8ArrayToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
	return { release: { ...manifest, hash, updatedAt: 0 }, bytes };
}

async function sync(...versions: [id: string, version: string][]) {
	const assigned = await Promise.all(versions.map(([id, version]) => managedRelease(id, version)));
	vi.stubGlobal('fetch', (url: URL) => {
		const found = assigned.find(({ release }) => release.hash === url.searchParams.get('hash'));
		return Promise.resolve(new Response(found?.bytes));
	});
	const watch = {
		localQueryResult: () => ({
			membershipId: 'mine',
			site: 'https://cloud.invalid',
			items: assigned.map(({ release }) => release),
		}),
		onUpdate: () => () => {},
	};
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Sync only watches the assignments query.
	const client = { watchQuery: () => watch } as unknown as ConvexReactClient;
	const stop = startManagedSync(client, cloudSessionStore.get()!, 'token');
	await vi.waitFor(() =>
		expect(
			getExtensions()
				.filter(({ source }) => source === 'managed')
				.map(({ manifest }) => [manifest.id, manifest.version]),
		).toEqual(expect.arrayContaining(versions)),
	);
	stop?.();
}

test('announces automatic updates to active extensions in one toast', async () => {
	vi.stubGlobal('location', { search: '', pathname: '/' });
	vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout: globalThis.setTimeout, clearTimeout }));
	const toast = vi.spyOn(toastManager, 'update');
	const titles = () => toast.mock.calls.map(([, { title }]) => title);
	const stop = startUpdateToasts();
	try {
		await startExtensions();
		await sync(['arm', '1.0.0'], ['drive', '1.0.0'], ['vision', '1.0.0']);
		expect(titles()).toEqual([]);
		setManagedEnabled('vision', false);
		await sync(['arm', '1.1.0'], ['drive', '1.1.0'], ['vision', '1.1.0']);
		setManagedEnabled('vision', true);
		expect(titles()).toEqual(['arm updated to v1.1.0', '2 extensions updated']);
		const [first, second] = toast.mock.calls.map(([id]) => id);
		expect(second).toBe(first);
		toastManager.close(first!);
		await sync(['arm', '1.2.0'], ['drive', '1.1.0'], ['vision', '1.1.0']);
		expect(titles().at(-1)).toBe('arm updated to v1.2.0');
	} finally {
		stop();
		toast.mockRestore();
		vi.unstubAllGlobals();
	}
});
