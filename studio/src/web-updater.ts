import { studioCommit } from '@/lib/build-info';
import { watchRelease } from '@/watch-release';

type WebUpdate = NonNullable<ReturnType<typeof findWebUpdate>>;

/** Finds a newer version of the web app that the browser found for `registration`, which may still be downloading */
export function findWebUpdate(registration: ServiceWorkerRegistration, onProgress?: (percent: number) => void) {
	// The first installation does not update the page that registered it.
	if (!registration.active || (!registration.installing && !registration.waiting)) {
		return undefined;
	}
	return {
		version: undefined as string | undefined,
		download: async () => {
			const worker = registration.installing ?? registration.waiting;
			if (!worker) {
				throw new Error('The new version is no longer available');
			}
			// Waits for the new version to finish precaching, so it can load offline
			await Promise.all([
				waitForInstall(worker),
				onProgress && showPrecacheProgress(registration, worker, onProgress).catch(() => {}),
			]);
		},
		restart: async () => {
			if (!navigator.serviceWorker.controller && !registration.waiting) {
				// On a first visit the new worker can activate without taking over this tab.
				location.reload();
				return;
			}
			const waiting = registration.waiting;
			if (!waiting) {
				throw new Error('The new version is no longer available');
			}
			// Every Studio tab reloads when the new version takes over, see `registerServiceWorker`
			// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Service workers have no origin argument
			waiting.postMessage({ type: 'SKIP_WAITING' });
			if (!navigator.serviceWorker.controller) {
				await waitForInstall(waiting, true);
				location.reload();
			}
		},
	};
}

/** Registers the web app's service worker, and calls `onDownloaded` once the browser downloads a newer version */
export async function registerServiceWorker(onDownloaded: (update: WebUpdate) => void): Promise<void> {
	// Open tabs would fail to load chunks the new version removed, so they all reload into it. The first service
	// worker never takes over open tabs, so this only happens when updating.
	navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());

	let registration: ServiceWorkerRegistration | undefined;
	try {
		registration = await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
	} catch {
		// Usually means there's no internet, ex. at an event, so there's nothing worth telling the user
		return;
	}
	// Some web archivers and extensions stub `register()` to resolve to `undefined`
	if (registration === undefined) {
		return;
	}
	const waitForUpdate = async (): Promise<void> => {
		const previous = registration.active;
		const update = findWebUpdate(registration);
		// The browser retries a failed download the next time it checks for a new version
		await update?.download().catch(() => {});
		// If this download failed, one that finished earlier may still be waiting
		if (update && (registration.waiting || registration.active !== previous)) {
			onDownloaded(update);
		}
	};
	registration.addEventListener('updatefound', () => void waitForUpdate());
	if (!STUDIO_EMBED && studioCommit !== null) {
		watchRelease('web', (commit) => {
			if (commit !== studioCommit) {
				void registration.update().catch(() => {});
			}
		});
	}
	// Another tab may have downloaded an update before we registered the listener.
	await waitForUpdate();
}

function waitForInstall(worker: ServiceWorker, waitForActivation = false): Promise<void> {
	return new Promise((resolve, reject) => {
		const settle = (): void => {
			if (
				worker.state === 'installing' ||
				(waitForActivation && worker.state !== 'activated' && worker.state !== 'redundant')
			) {
				return;
			}
			worker.removeEventListener('statechange', settle);
			if (worker.state === 'redundant') {
				reject(new Error("Couldn't download the new version"));
			} else {
				resolve();
			}
		};
		worker.addEventListener('statechange', settle);
		settle();
	});
}

/**
 * Calls `onProgress` with how many of the new version's files `worker` has precached, until it finishes. Workbox
 * doesn't report its progress, so this reads the file list from the new service worker and checks Workbox's cache.
 */
async function showPrecacheProgress(
	registration: ServiceWorkerRegistration,
	worker: ServiceWorker,
	onProgress: (percent: number) => void,
): Promise<void> {
	const response = await fetch(worker.scriptURL, { cache: 'no-cache' });
	if (!response.ok) {
		return;
	}
	const script = await response.text();
	// Matches Workbox's cache keys, which add the revision to files without a hash in their name
	const files = new Set<string>();
	for (const [, url = '', revision] of script.matchAll(/\{url:"([^"]+)",revision:(?:null|"([^"]+)")\}/gu)) {
		const key = new URL(url, worker.scriptURL);
		if (revision !== undefined) {
			key.searchParams.set('__WB_REVISION__', revision);
		}
		files.add(key.href);
	}
	if (files.size === 0) {
		return;
	}
	// Each version shares this cache, so files that didn't change are already in it and don't count toward the download
	const cache = await caches.open(`workbox-precache-v2-${registration.scope}`);
	let alreadyCached: number | undefined;
	while (worker.state === 'installing') {
		// oxlint-disable-next-line no-await-in-loop -- Checks again a moment after the last check
		const [requests] = await Promise.all([
			cache.keys(),
			new Promise<void>((resolve) => {
				setTimeout(resolve, 200);
			}),
		]);
		const cached = requests.filter((request) => files.has(request.url)).length;
		alreadyCached ??= cached;
		const remaining = files.size - alreadyCached;
		onProgress(remaining > 0 ? Math.floor(((cached - alreadyCached) / remaining) * 100) : 100);
	}
}
