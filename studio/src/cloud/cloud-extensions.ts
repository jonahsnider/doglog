import { createAtom } from '@tanstack/store';
import type { ConvexReactClient } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { ConvexError } from 'convex/values';
import { clear, createStore, get, set } from 'idb-keyval';
import * as z from 'zod';
import { createId } from '@doglog/dashboards/lib/random-id';
import { supportsExtensions } from '@/embed/mode';
import { reachableFromWeb } from '@/storage/connection';
import { teamStorageStore } from '@/storage/team-storage';
import { sha256 } from '@/three/cloud-robots';
import { api } from '../../../cloud/convex/_generated/api.js';
import { type CloudSession, cloudSessionStore } from './session';
import { type TeamCodec, teamCodecStore } from './team-secret';

const metadata = z.object({ id: z.string().min(1), hash: z.string().regex(/^[a-f0-9]{64}$/u) });
type Package = z.infer<typeof metadata> & { revision: string; bytes?: Uint8Array };
type Listed = NonNullable<FunctionReturnType<typeof api.extensions.list>>;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const cache = createStore('doglog-cloud-extensions', 'packages');
const packages = createAtom<readonly Package[]>([]);
let loading = Promise.resolve();

async function load(session: CloudSession | null) {
	packages.set([]);
	try {
		if (!session) {
			await clear(cache);
			return;
		}
		const saved = await get<{ membershipId: string; items: Package[] }>('packages', cache);
		if (session === cloudSessionStore.get() && teamCodecStore.get() !== 'needs-secret' && saved) {
			if (saved.membershipId === session.membershipId) {
				packages.set(saved.items);
			} else {
				await clear(cache);
			}
		}
	} catch {
		// Work in memory when IndexedDB is unavailable.
	}
}

if (supportsExtensions) {
	loading = load(cloudSessionStore.get());
	cloudSessionStore.subscribe((session) => {
		loading = load(session);
	});
	teamCodecStore.subscribe((codec) => {
		if (codec === 'needs-secret') {
			loading = load(null);
		}
	});
}

function save(session: CloudSession, items: Package[]) {
	if (cloudSessionStore.get()?.membershipId !== session.membershipId || teamCodecStore.get() === 'needs-secret') {
		return;
	}
	const current = packages.get();
	// The publishing window can finish saving the same bytes while a download is in flight.
	for (const item of items) {
		const known = current.find((other) => other.id === item.id && other.hash === item.hash);
		if (known?.bytes) {
			item.bytes = known.bytes;
		}
	}
	if (current.length === items.length && current.every((item, index) => item === items[index])) {
		return;
	}
	packages.set(items);
	void set('packages', { membershipId: session.membershipId, items }, cache).catch(() => {});
}

export async function watchCloudExtensions(callback: (items: readonly Package[]) => void) {
	let restore;
	do {
		restore = loading;
		await restore; // oxlint-disable-line no-await-in-loop -- A session change can start another restore.
	} while (restore !== loading);
	const subscription = packages.subscribe(callback);
	callback(packages.get());
	return () => subscription.unsubscribe();
}

type Expected = { membershipId: string; revision: string | null };
export function checkRevision(expected: Expected | undefined, membershipId: string, revision: string | null) {
	if (expected && (membershipId !== expected.membershipId || revision !== expected.revision)) {
		throw new Error('The team or extension changed. Review the latest version and try again.');
	}
}

export function extensionPurpose(key: string, revision: string) {
	return `extension:${key}:${revision}`;
}

export function extensionKey(teamId: string, id: string) {
	return sha256(encoder.encode(JSON.stringify([teamId, id])).buffer);
}

function path(key: string, revision: string) {
	return `extensions/${key}/${revision}.doglogx`;
}

async function storageFor(teamId: string) {
	const storage = teamStorageStore.get();
	if (storage?.teamId !== teamId) {
		throw new Error('Connect team storage to share extensions');
	}
	if (!STUDIO_NATIVE && !reachableFromWeb(storage.connection)) {
		throw new Error('Use the desktop app to access extensions in your team’s storage');
	}
	const { createStorage } = await import('@/storage/client');
	return createStorage(storage.connection);
}

export async function readCloudExtension(
	teamId: string,
	codec: TeamCodec,
	row: Listed[number],
	cached: readonly Package[],
): Promise<Package | undefined> {
	const { key, revision } = row;
	const decoded = await codec.decode(extensionPurpose(key, revision), row);
	const { id, hash } = metadata.parse(JSON.parse(decoder.decode(decoded)));
	if ((await extensionKey(teamId, id)) !== key) {
		return undefined;
	}
	const known = cached.find((item) => item.id === id);
	if (known?.bytes && known.hash === hash) {
		return known.revision === revision ? known : { ...known, revision };
	}
	// Keep the revision even without a usable file so a member can replace or remove it.
	const item = { id, hash, revision };
	try {
		const storage = await storageFor(teamId);
		const bytes = await storage.read(path(key, revision));
		if ((await sha256(bytes)) === hash) {
			return { ...item, bytes: new Uint8Array(bytes) };
		}
	} catch {
		// Retry on reconnect or when the storage connection changes.
	}
	return item;
}

export function startCloudExtensionSync(client: ConvexReactClient, session: CloudSession, codec: TeamCodec) {
	if (!supportsExtensions) {
		return undefined;
	}
	const watch = client.watchQuery(api.extensions.list, {});
	let latest = 0;
	const sync = async () => {
		const run = ++latest;
		const listed = watch.localQueryResult();
		if (!listed) {
			return;
		}
		await loading;
		const items = await Promise.all(
			listed.map((row) => readCloudExtension(session.teamId, codec, row, packages.get()).catch(() => undefined)),
		);
		if (run === latest) {
			save(
				session,
				items.filter((item) => item !== undefined),
			);
		}
	};
	const update = () => void sync().catch(() => {});
	const stop = watch.onUpdate(update);
	const storage = teamStorageStore.subscribe(update);
	window.addEventListener('online', update);
	update();
	return () => {
		latest += 1;
		stop();
		storage.unsubscribe();
		window.removeEventListener('online', update);
	};
}

function message(error: unknown) {
	return error instanceof ConvexError && typeof error.data === 'string'
		? new Error(error.data, { cause: error })
		: error;
}

export async function publishExtension(id: string, bytes: Uint8Array, expected?: Expected): Promise<void> {
	const { live } = await import('./cloud-robot-projects');
	const { session, codec } = live('publish extensions');
	const { cloudClient } = await import('./deployment');
	await loading;
	const previous = packages.get().find((item) => item.id === id)?.revision ?? null;
	checkRevision(expected, session.membershipId, previous);
	const revision = createId();
	const copy = new Uint8Array(bytes);
	const [storage, key, hash] = await Promise.all([
		storageFor(session.teamId),
		extensionKey(session.teamId, id),
		sha256(copy.buffer),
	]);
	const encoded = await codec.encode(extensionPurpose(key, revision), encoder.encode(JSON.stringify({ id, hash })));
	await storage.write(path(key, revision), copy, 'application/zip');
	try {
		await cloudClient.mutation(api.extensions.publish, {
			membershipId: session.membershipId,
			epoch: codec.epoch,
			key,
			previous,
			revision,
			...encoded,
		});
	} catch (error) {
		if (error instanceof ConvexError) {
			await storage.remove(path(key, revision)).catch(() => {});
		}
		throw message(error);
	}
	const current = packages.get().find((item) => item.id === id);
	if ((current?.revision ?? null) === previous) {
		save(session, [...packages.get().filter((item) => item.id !== id), { id, hash, revision, bytes: copy }]);
	}
	if (previous !== null) {
		await storage.remove(path(key, previous)).catch(() => {});
	}
}

export async function removeCloudExtension(id: string, expected?: Expected): Promise<void> {
	const { live } = await import('./cloud-robot-projects');
	const { session, codec } = live('remove extensions');
	const { cloudClient } = await import('./deployment');
	await loading;
	const revision = packages.get().find((item) => item.id === id)?.revision;
	if (revision === undefined) {
		throw new Error('This extension is unavailable');
	}
	checkRevision(expected, session.membershipId, revision);
	const key = await extensionKey(session.teamId, id);
	try {
		await cloudClient.mutation(api.extensions.remove, {
			membershipId: session.membershipId,
			epoch: codec.epoch,
			key,
			revision,
		});
	} catch (error) {
		throw message(error);
	}
	save(
		session,
		packages.get().filter((item) => item.id !== id || item.revision !== revision),
	);
	await storageFor(session.teamId)
		.then((storage) => storage.remove(path(key, revision)))
		.catch(() => {});
}
