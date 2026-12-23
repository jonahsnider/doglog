import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import type { ConvexReactClient } from 'convex/react';
import type { FunctionReturnType } from 'convex/server';
import { clear, createStore, get, set } from 'idb-keyval';
import { uint8ArrayToBase64 } from 'uint8array-extras';
import * as z from 'zod';
import { supportsExtensions } from '@/embed/mode';
import { compatibilityError, unpackExtension, type ExtensionManifest } from '@/extensions/manifest';
import { createPersistedAtom } from '@/lib/persisted-store';
import { api } from '../../../cloud/convex/_generated/api.js';
import { type CloudSession, cloudSessionStore } from './session';

type Assignment = NonNullable<FunctionReturnType<typeof api.registry.assigned>>['items'][number];
type Cached = { release: Assignment; bytes: Uint8Array<ArrayBuffer> };
type Installed = Cached & ReturnType<typeof unpackExtension>;
type Managed<T = Installed> = { release: Assignment; installed?: T; issue?: string; retry?: boolean };
type Saved = { membershipId: string; studioVersion: string; packages: Managed<Cached>[] };
const cache = createStore('doglog-managed-extensions', 'packages');
const items = createAtom<readonly Managed[]>([]);
const disabled = createPersistedAtom('managed-disabled', z.array(z.string()), [] as string[], { saveInitial: false });
const preview = STUDIO_DESKTOP && STUDIO_VERSION.startsWith('0.1.');

export function setManagedEnabled(id: string, enabled: boolean) {
	disabled.set((current) => (enabled ? current.filter((value) => value !== id) : [...current, id]));
}

export function useManagedIssues() {
	return useSelector(items);
}

export type ExtensionArtifact = {
	id: string;
	revision: string;
	bytes?: Uint8Array;
	package?: ReturnType<typeof unpackExtension>;
	disabled?: boolean;
	issue?: string;
	metadata?: ExtensionManifest;
};

function artifact({ release, installed, issue }: Managed): ExtensionArtifact {
	const { id, name, version, studioVersion, hash } = release;
	return {
		id,
		revision: installed?.release.hash ?? hash,
		bytes: installed?.bytes,
		package: installed,
		disabled: disabled.get().includes(id),
		issue: installed ? undefined : issue,
		metadata: { id, name, version, studioVersion, widgets: [] },
	};
}
export async function watchManagedExtensions(callback: (all: ExtensionArtifact[]) => void) {
	let pending;
	do {
		pending = loading;
		await pending; // oxlint-disable-line no-await-in-loop -- A session change can start another restore.
	} while (pending !== loading);
	const update = () => callback(items.get().map((item) => artifact(item)));
	items.subscribe(update);
	disabled.subscribe(update);
	update();
}

async function verify({ release, bytes }: Cached): Promise<Installed> {
	const hash = uint8ArrayToBase64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)));
	if (hash !== release.hash) {
		throw new Error('The downloaded extension failed its integrity check.');
	}
	const unpacked = unpackExtension(bytes);
	const { manifest } = unpacked;
	if (
		manifest.id !== release.id ||
		manifest.version !== release.version ||
		manifest.studioVersion !== release.studioVersion
	) {
		throw new Error('The package does not match its registry entry.');
	}
	return { release, bytes, ...unpacked };
}

async function restore(session: CloudSession | null) {
	items.set([]);
	if (!session) {
		disabled.set([]);
		await clear(cache);
		return;
	}
	const saved = await get<Saved>('installed', cache);
	if (session !== cloudSessionStore.get() || !saved) {
		return;
	}
	if (saved.membershipId !== session.membershipId) {
		disabled.set([]);
		await clear(cache);
		return;
	}
	const restored = await Promise.all(
		saved.packages.map(async ({ installed: cached, release, issue, retry }) => {
			const installed = cached && (await verify(cached).catch(() => undefined));
			const reconsider = saved.studioVersion !== STUDIO_VERSION || (cached !== undefined && !installed);
			return { release, installed, issue: reconsider ? undefined : issue, retry: reconsider || retry === true };
		}),
	);
	if (session === cloudSessionStore.get()) {
		items.set(restored);
	}
}

let loading = Promise.resolve();
if (supportsExtensions) {
	loading = restore(cloudSessionStore.get()).catch(() => {});
	cloudSessionStore.subscribe((session) => {
		disabled.set([]);
		loading = restore(session).catch(() => {});
	});
}

function save(session: CloudSession, next: Managed[]) {
	items.set(next);
	const packages = next.map(({ installed, ...state }) => ({
		...state,
		installed: installed && { release: installed.release, bytes: installed.bytes },
	}));
	const saved: Saved = { membershipId: session.membershipId, studioVersion: STUDIO_VERSION, packages };
	void set('installed', saved, cache).catch(() => {});
}

async function download(site: string, token: string, release: Assignment, signal: AbortSignal) {
	const url = new URL('/registry/download', site);
	url.searchParams.set('id', release.id);
	url.searchParams.set('hash', release.hash);
	const response = await fetch(url, {
		headers: { Authorization: `Bearer ${token}` },
		cache: 'no-store',
		redirect: 'error',
		signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
	});
	if (!response.ok) {
		throw new Error('Download failed.');
	}
	return new Uint8Array(await response.arrayBuffer());
}

export async function prepareManagedUpdate(
	release: Assignment,
	installed: Installed | undefined,
	fetchBytes: () => Promise<Uint8Array<ArrayBuffer>>,
): Promise<Managed> {
	if (installed?.release.hash === release.hash) {
		return { release, installed };
	}
	const issue = compatibilityError(release.studioVersion, STUDIO_VERSION, preview);
	if (issue !== undefined) {
		return {
			release,
			installed,
			issue: installed
				? `Version ${release.version} targets Studio ${release.studioVersion}. You can keep using version ${installed.manifest.version}.`
				: issue,
		};
	}
	const bytes = await fetchBytes().catch(() => undefined);
	if (!bytes) {
		return { release, installed, issue: 'Download failed. Studio will retry automatically.', retry: true };
	}
	try {
		return { release, installed: await verify({ release, bytes }) };
	} catch (error) {
		return { release, installed, issue: error instanceof Error ? error.message : String(error) };
	}
}

export function startManagedSync(client: ConvexReactClient, session: CloudSession, token: string | null) {
	if (!supportsExtensions || token === null) {
		return undefined;
	}
	const watch = client.watchQuery(api.registry.assigned, {});
	let controller: AbortController | undefined;
	let retry: number | undefined;
	let delay = 1000;
	function cancel() {
		controller?.abort();
		window.clearTimeout(retry);
	}
	const sync = async () => {
		cancel();
		controller = new AbortController();
		const { signal } = controller;
		const current = () => !signal.aborted && cloudSessionStore.get() === session;
		const result = watch.localQueryResult();
		if (result?.membershipId !== session.membershipId) {
			return;
		}
		await loading;
		if (!current()) {
			return;
		}
		const { site, items: assigned } = result;
		const kept = items.get().filter((item) => assigned.some((row) => row.id === item.release.id));
		if (kept.length !== items.get().length) {
			save(session, kept);
		}
		const preferences = disabled.get().filter((id) => assigned.some((row) => row.id === id));
		if (preferences.length !== disabled.get().length) {
			disabled.set(preferences);
		}
		let failed = false;
		for (const release of assigned) {
			const known = items.get().find((item) => item.release.id === release.id);
			if (known?.release.hash === release.hash && known.retry !== true) {
				continue;
			}
			// react-doctor-disable-next-line react-doctor/async-await-in-loop -- Limit memory to one incoming archive at a time
			const next = await prepareManagedUpdate(release, known?.installed, () => download(site, token, release, signal)); // oxlint-disable-line no-await-in-loop
			if (!current()) {
				return;
			}
			failed ||= next.retry === true;
			save(session, [...items.get().filter((item) => item !== known), next]);
		}
		if (failed) {
			retry = window.setTimeout(update, delay);
			delay = Math.min(60_000, delay * 2);
		} else {
			delay = 1000;
		}
	};
	const update = () => void sync().catch(() => {});
	const stop = watch.onUpdate(update);
	window.addEventListener('online', update);
	update();
	return () => {
		cancel();
		stop();
		window.removeEventListener('online', update);
	};
}
