import initLoro from 'loro-crdt/web/loro_wasm.js';

const preloadReloadKey = 'doglog-studio:preload-reload';
const preloadReloadCooldownMs = 30_000;

/** Reload once when an uncontrolled tab fails to fetch a chunk a newer deploy removed. */
function handlePreloadError(event: Event): void {
	if (!navigator.onLine) {
		return;
	}
	try {
		const stored = sessionStorage.getItem(preloadReloadKey);
		const lastReload = stored === null ? Number.NaN : Number(stored);
		if (Number.isFinite(lastReload) && Date.now() - lastReload < preloadReloadCooldownMs) {
			return;
		}
		sessionStorage.setItem(preloadReloadKey, String(Date.now()));
	} catch {
		// Without storage to prevent a reload loop, let the error surface instead
		return;
	}
	event.preventDefault();
	location.reload();
}

if (import.meta.env.PROD) {
	addEventListener('vite:preloadError', handlePreloadError);
}

// WebKit cannot load the cached WASM through Loro's synchronous browser entry when offline.
// Await Loro here, before evaluating app modules that open dashboard documents as they're imported.
await initLoro();
await import('./main.tsx');
