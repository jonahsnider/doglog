/** Finds a newer version of the web app that the browser found for `registration`, which may still be downloading */
export function findWebUpdate(registration: ServiceWorkerRegistration, onProgress: (percent: number) => void) {
	// A page the service worker doesn't control came from the network, so it's already the newest version
	if (!navigator.serviceWorker.controller || (!registration.installing && !registration.waiting)) {
		return undefined;
	}
	return {
		version: undefined as string | undefined,
		download: async () => {
			// A download that failed, ex. without internet, discards the new version, so this finds it again
			if (!registration.installing && !registration.waiting) {
				await registration.update();
			}
			const worker = registration.installing ?? registration.waiting;
			if (!worker) {
				throw new Error('The new version is no longer available');
			}
			// Waits for the new version to finish precaching, so it can load offline
			await Promise.all([
				waitForInstall(worker),
				showPrecacheProgress(registration, worker, onProgress).catch(() => {}),
			]);
		},
		restart: () => {
			if (!registration.waiting) {
				throw new Error('The new version is no longer available');
			}
			// Every Studio tab reloads when the new version takes over, see `registerServiceWorker`
			// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Service workers have no origin argument
			registration.waiting.postMessage({ type: 'SKIP_WAITING' });
		},
	};
}

function waitForInstall(worker: ServiceWorker): Promise<void> {
	return new Promise((resolve, reject) => {
		const settle = (): void => {
			if (worker.state === 'installing') {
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
