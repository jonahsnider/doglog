import type { ExtensionArtifact } from '@/cloud/managed-extensions';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { createStore, entries, get, del, set } from 'idb-keyval';
import { clearDiagnostics, reportDiagnostic } from './diagnostics';
import * as manifests from './manifest';

export type Extension = {
	readonly key: string;
	readonly manifest: manifests.ExtensionManifest;
	readonly source: 'local' | 'team' | 'development' | 'managed';
	readonly disabled?: boolean;
	readonly active: boolean;
	readonly baseUrl: string;
	readonly url?: string;
	readonly error?: string;
	readonly revision?: string;
	readonly unavailable?: boolean;
};
type Package = { bytes: Uint8Array; files: Record<string, Uint8Array> };
type Saved = Uint8Array | { url: string; manifest: manifests.ExtensionManifest };
const packages = new Map<string, Package>();
const installed = createAtom<readonly Extension[]>([]);
const preference = 'disableExtensions';
const disabled = createPersistedAtom(preference, z.boolean(), false);
let safeMode = false;
let updates: BroadcastChannel | undefined;
// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Broadcast channels have no origin argument
const notify = (key: string) => updates?.postMessage(key);
disabled.subscribe(() => resolveExtensions(installed.get()));
const openStorage = () => createStore('doglog-extensions', 'installed');
let storage = openStorage();
const priority = { development: 0, local: 1, managed: 2, team: 3 };
export function useExtensions() {
	return useSelector(installed);
}
export function getExtensions() {
	return installed.get();
}
export function useExtensionsDisabled() {
	return useSelector(disabled);
}
export function setExtensionsDisabled(value: boolean) {
	disabled.set(value);
}

export function canRun(item: Extension) {
	return !safeMode && !disabled.get() && item.disabled !== true && item.error === undefined;
}
function resolveExtensions(all: readonly Extension[]) {
	const seen = new Set<string>();
	const resolved: Extension[] = [];
	for (const item of all.toSorted((a, b) => priority[a.source] - priority[b.source])) {
		const active = canRun(item) && !seen.has(item.manifest.id);
		if (active) {
			seen.add(item.manifest.id);
		}
		resolved.push(item.active === active ? item : { ...item, active });
	}
	installed.set(resolved);
}

function requireExtension(key: string) {
	const item = installed.get().find((ext) => ext.key === key);
	if (!item) {
		throw new Error('This extension is no longer installed.');
	}
	return item;
}
function register(item: Omit<Extension, 'active'>) {
	const error = item.error ?? manifests.compatibilityError(item.manifest.studioVersion);
	if (error !== undefined) {
		reportDiagnostic(item.key, '', 'error', error);
	}
	resolveExtensions([...installed.get().filter((ext) => ext.key !== item.key), { ...item, error, active: false }]);
}
function forget(key: string) {
	packages.delete(key);
	clearDiagnostics(key);
	resolveExtensions(installed.get().filter((item) => item.key !== key));
}

function registerLocal(bytes: Uint8Array, unpacked: ReturnType<typeof manifests.unpackExtension>) {
	const { manifest, files } = unpacked;
	const key = `local:${manifest.id}`;
	packages.set(key, { bytes, files });
	register({ key, source: 'local', manifest, baseUrl: 'https://extension.invalid/' });
}

export function extensionFiles(key: string) {
	const pkg = packages.get(key);
	if (!pkg) {
		throw new Error('This extension has no installed package.');
	}
	return pkg.files;
}
export function exportExtension(key: string) {
	if (requireExtension(key).source === 'managed') {
		throw new Error('Managed extensions cannot be exported.');
	}
	const pkg = packages.get(key);
	if (!pkg) {
		throw new Error('Install a packaged extension first.');
	}
	return pkg.bytes;
}

export async function installExtension(bytes: Uint8Array, replace = false) {
	const unpacked = manifests.unpackExtension(bytes);
	const key = `local:${unpacked.manifest.id}`;
	if (!replace && packages.has(key)) {
		throw new Error('Confirm replacement of the installed extension.');
	}
	await set(key, bytes, storage);
	registerLocal(bytes, unpacked);
	notify(key);
}

type Expected = { membershipId: string; revision: string | null };
export async function publishExtension(key: string, expected?: Expected) {
	const item = requireExtension(key);
	if (item.source !== 'local') {
		throw new Error('Choose a locally installed package to publish.');
	}
	const cloud = await import('@/cloud/cloud-extensions');
	await cloud.publishExtension(item.manifest.id, exportExtension(key), expected);
}

export async function removeExtension(key: string, expected?: Expected) {
	const item = requireExtension(key);
	if (item.source === 'managed') {
		throw new Error('Managed extensions can only be disabled.');
	}
	if (item.source === 'team') {
		const cloud = await import('@/cloud/cloud-extensions');
		await cloud.removeCloudExtension(item.manifest.id, expected);
		return;
	}
	await del(key, storage);
	notify(key);
	forget(key);
}

async function fetchManifest(url: string) {
	const response = await fetch(manifests.developmentUrl(url), {
		credentials: 'omit',
		redirect: 'error',
		cache: 'no-store',
		signal: AbortSignal.timeout(8000),
	});
	if (!response.ok) {
		throw new Error(`Could not load the extension manifest (HTTP ${response.status}).`);
	}
	return manifests.manifestSchema.parse(await response.json());
}
function registerDevelopment(url: string, manifest: manifests.ExtensionManifest, error?: string) {
	register({
		key: `development:${manifest.id}`,
		source: 'development',
		manifest,
		url,
		baseUrl: new URL('.', url).href,
		error,
	});
}
export async function connectExtension(input: string) {
	const url = manifests.developmentUrl(input).href;
	const manifest = await fetchManifest(url);
	const key = `development:${manifest.id}`;
	const previous = installed.get().find((item) => item.key === key);
	if (previous && previous.url !== url) {
		throw new Error('Disconnect the other development server for this extension first.');
	}
	await set(key, { url, manifest }, storage);
	registerDevelopment(url, manifest);
	notify(key);
}
export async function reloadExtension(key: string) {
	const item = requireExtension(key);
	const { url } = item;
	if (url === undefined) {
		throw new Error('Choose a development server to reconnect.');
	}
	try {
		const manifest = await fetchManifest(url);
		if (manifest.id !== item.manifest.id) {
			throw new Error('The extension ID changed. Disconnect and add this server again.');
		}
		if (!installed.get().includes(item)) {
			return;
		}
		await set(key, { url, manifest }, storage);
		registerDevelopment(url, manifest);
	} catch (error) {
		if (installed.get().includes(item)) {
			registerDevelopment(url, item.manifest, error instanceof Error ? error.message : String(error));
		}
		throw error;
	}
}
function syncPackages(source: 'team' | 'managed', artifacts: readonly ExtensionArtifact[]) {
	for (const item of installed.get()) {
		if (item.source === source && !artifacts.some(({ id }) => id === item.manifest.id)) {
			forget(item.key);
		}
	}
	for (const { id, revision, bytes, package: pkg, disabled: off, issue, metadata } of artifacts) {
		const key = `${source}:${id}`;
		const previous = installed.get().find((item) => item.key === key);
		if (
			previous?.revision === revision &&
			previous.disabled === off &&
			(bytes !== undefined || previous.error === issue) &&
			packages.get(key)?.bytes === bytes
		) {
			continue;
		}
		const base = { key, source, revision, disabled: off };
		try {
			if (!bytes) {
				throw new Error(issue ?? 'Could not download this extension from team storage.');
			}
			const { manifest, files } = pkg ?? manifests.unpackExtension(bytes);
			if (manifest.id !== id) {
				throw new Error('The package ID differs from its team record.');
			}
			packages.set(key, { files, bytes });
			register({ ...base, manifest, baseUrl: 'https://extension.invalid/' });
		} catch (error) {
			packages.delete(key);
			register({
				...base,
				baseUrl: '',
				unavailable: true,
				error: issue ?? (error instanceof Error ? error.message : String(error)),
				manifest: metadata ?? { id, name: id, version: '', studioVersion: '', widgets: [] },
			});
		}
	}
}

async function restore(key: string, saved: Saved | undefined) {
	try {
		if (!saved) {
			forget(key);
		} else if (saved instanceof Uint8Array) {
			registerLocal(saved, manifests.unpackExtension(saved));
		} else {
			registerDevelopment(saved.url, saved.manifest, 'Development server disconnected.');
			if (!safeMode && !disabled.get()) {
				await reloadExtension(key);
			}
		}
	} catch (error) {
		reportDiagnostic(key, '', 'error', String(error));
	}
}

export function watchExtensions(listener: () => void) {
	return installed.subscribe(listener).unsubscribe;
}

let startup: Promise<void> | undefined;
export function startExtensions() {
	startup ??= initializeExtensions();
	return startup;
}
async function initializeExtensions() {
	if (import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1') {
		return;
	}
	safeMode =
		new URLSearchParams(location.search).has(preference) ||
		(STUDIO_DESKTOP && (await invoke<boolean>('extensions_disabled')));
	updates = new BroadcastChannel('doglog-extensions');
	updates.addEventListener('message', ({ data: key }: MessageEvent<unknown>) => {
		if (typeof key === 'string' && (key.startsWith('local:') || key.startsWith('development:'))) {
			void get<Saved>(key, storage).then((saved) => restore(key, saved));
		}
	});
	const saved = await entries<string, Saved>(storage).catch((error: unknown) => {
		if (error instanceof DOMException && error.name === 'AbortError') {
			storage = openStorage();
			return entries<string, Saved>(storage);
		}
		throw error;
	});
	await Promise.all(saved.map(([key, value]) => restore(key, value)));
	await Promise.all([
		import('@/cloud/cloud-extensions').then(({ watchCloudExtensions }) =>
			watchCloudExtensions((items) => syncPackages('team', items)),
		),
		import('@/cloud/managed-extensions').then(({ watchManagedExtensions }) =>
			watchManagedExtensions((items) => syncPackages('managed', items)),
		),
	]);
}
