import * as Sentry from '@sentry/react';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { SceneBoundary } from '@/three/scene-boundary';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { startBackgrounds } from './extensions/background';
import { startProcessors } from './extensions/processors';
import { startExtensionFields } from './extensions/fields';
import { startExtensions } from './extensions/manager';
import { createStudioHistory } from './extensions/page-links';
import { extensionsReady } from './extensions/pages';
import { startUpdateToasts } from './extensions/update-toast';
import { serveAgents } from './agent/desktop.ts';
import { setAppRouter } from './lib/app-router.ts';
import { registerWebMcpTools } from './agent/webmcp.ts';
import { watchPlaybackFps } from './desktop/power.ts';
import { setUpAppMenu } from './desktop/app-menu.ts';
import { trackHistory } from './commands/history.ts';
import { flushPendingToasts } from './components/toast.tsx';
import { Toasts } from './components/toasts.tsx';
import { restoreLastPage, trackLastPage } from './last-page.ts';
import { openCloudLink, resumeCloudLink } from './cloud/cloud-link';
import { handleOpenedLinks } from './lib/studio-links.ts';
import { startEmbed } from './embed/host.ts';
import { embedded, iosCloud, supportsExtensions } from './embed/mode.ts';
import { handleDroppedLogPaths, handleLaunchedLogFiles, handleOpenedLogFiles } from './data/open-log.tsx';
import { setupLogPriority } from './data/setup-log-priority.ts';
import { restoreLive } from './data/restore-live.ts';
import { finishRestoringLive, trackLiveSession } from './data/restoring-live.ts';
import { isSourceWindow, startSourceWindows } from './desktop/source-windows.ts';
import { connect, getSources, reopenDevLog, subscribeSource } from './data/source.ts';
import { reducesMotion } from './lib/motion.ts';
import { startSentry } from './lib/start-sentry';
import { isInstalledWebApp, trackWebInstallPrompt } from './lib/web-install.ts';
import { syncMediaSession } from './timeline/media-session.ts';
import { routeTree } from './routeTree.gen.ts';
import { hasFrostedFrame, hasNativeBackdrop, syncTheme, updateSettings } from './settings.ts';
import { StudioTheme } from './theme/studio-theme.tsx';
import { syncTeamColors } from './theme/team-colors.ts';
import { syncRobotParts } from './three/robot-parts-store.ts';
import { startSharing } from './sharing/sharing.ts';
import { startRestoringSelections } from './simulator/mode-fields.ts';
import { startSimulatorControls } from './simulator/connection.ts';
import { watchSimulator } from './simulator/start-simulator.tsx';
import { runLogSync } from './sync/sync.ts';
import { runUploads } from './storage/uploads.ts';
import { offerWebUpdate } from './updater.ts';
import { registerServiceWorker } from './web-updater.ts';

/** Whether a frame's parent is Studio itself, which can read its location */
function isSameOriginFrame(): boolean {
	try {
		return window.parent.location.origin === location.origin;
	} catch {
		return false;
	}
}

startSentry();

if (iosCloud) {
	document
		.querySelector('meta[name="viewport"]')
		?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no');
	document.documentElement.dataset['iosCloud'] = '';
	// A pinch over a control must not turn into a tap when page zoom is disabled.
	document.addEventListener(
		'touchstart',
		(event) => {
			if (event.touches.length > 1) {
				event.preventDefault();
			}
		},
		{ passive: false },
	);
	updateSettings({ theme: 'system', themePreset: 'neutral' });
}
syncTheme();
syncTeamColors();
syncRobotParts();
// Loaded separately, since it isn't needed to start
void import('./widgets/field/season-files.ts').then(({ removeUnusedSeasons }) => removeUnusedSeasons()).catch(() => {});
// Embeds only show what the host page gives them, see the embedding spec
if (!embedded && !iosCloud) {
	syncMediaSession();
	startSharing();
	if (!STUDIO_SYSTEMCORE) {
		if (supportsExtensions) {
			startProcessors();
			startUpdateToasts();
		}
		void startExtensions()
			.catch(Sentry.captureException)
			.finally(() => {
				extensionsReady.set(true);
				if (supportsExtensions) {
					startExtensionFields();
				}
			});
		void runUploads();
		startRestoringSelections();
		startSimulatorControls();
	}
}
if (STUDIO_NATIVE) {
	void handleOpenedLogFiles();
	void runLogSync();
}
if (STUDIO_DESKTOP) {
	if (hasFrostedFrame) {
		document.documentElement.dataset['frostedFrame'] = '';
	}
	if (hasNativeBackdrop) {
		document.documentElement.dataset['nativeBackdrop'] = '';
	}
	void handleDroppedLogPaths();
	void watchSimulator();
	startSourceWindows();
	trackLiveSession();
	let lastHasSource = false;
	subscribeSource(() => {
		const { logs, live } = getSources();
		const hasSource = logs.length > 0 || live !== undefined;
		if (hasSource !== lastHasSource) {
			lastHasSource = hasSource;
			void invoke('set_window_has_source', { hasSource }).catch(() => {});
		}
	});
} else if (!STUDIO_NATIVE && !STUDIO_SYSTEMCORE && !iosCloud) {
	if (!embedded) {
		const resumed = resumeCloudLink(new URL(location.href));
		if (resumed) {
			history.replaceState(history.state, '', resumed);
		}
		trackWebInstallPrompt();
		handleLaunchedLogFiles();
	}
	if (import.meta.env.PROD && 'serviceWorker' in navigator) {
		// Wait until load so precaching doesn't compete with the initial page's resources. The async web entry can
		// finish after that event has already fired.
		if (document.readyState === 'complete') {
			void registerServiceWorker(offerWebUpdate);
		} else {
			addEventListener('load', () => void registerServiceWorker(offerWebUpdate), { once: true });
		}
	}
}
// A window opened for a moved source gets its live session from the window it came from
if (STUDIO_SYSTEMCORE) {
	void connect(location.hostname);
} else if (!isSourceWindow && !embedded && !iosCloud) {
	void restoreLive().finally(finishRestoringLive);
}
if (import.meta.env.DEV && !embedded) {
	void reopenDevLog();
}

// Only apps reopen to the last page, the website shares their storage and shouldn't change where they reopen
const reopensLastPage = !embedded && !iosCloud && (STUDIO_SYSTEMCORE || STUDIO_NATIVE || isInstalledWebApp());
if (reopensLastPage) {
	restoreLastPage();
}

// An embed's page stays at `/embed` so reloading it is still an embed
const router = createRouter({
	routeTree,
	history:
		embedded || iosCloud ? createMemoryHistory({ initialEntries: [iosCloud ? '/cloud' : '/'] }) : createStudioHistory(),
});

declare module '@tanstack/react-router' {
	interface Register {
		router: typeof router;
	}
}

trackHistory(router);
setAppRouter(router);
if (supportsExtensions) {
	startBackgrounds(router);
}
setupLogPriority(router);
if (STUDIO_NATIVE) {
	void handleOpenedLinks(router);
}
if (STUDIO_DESKTOP) {
	void watchPlaybackFps();
	void setUpAppMenu(router);
	void serveAgents(router);
} else if (iosCloud) {
	void import('./embed/ios-cloud').then(({ startCloudBridge }) =>
		startCloudBridge((link) => openCloudLink(router, link)),
	);
} else if (embedded) {
	startEmbed(router);
} else if (!STUDIO_SYSTEMCORE) {
	registerWebMcpTools();
}
if (reopensLastPage) {
	trackLastPage(router);
}

// Only the embed page can be shown in another site's frame, other pages refuse to load in a frame, see the embedding spec.
// The server also says so, but pages the service worker serves don't have its headers.
const framed = !STUDIO_NATIVE && !embedded && window.top !== window && !isSameOriginFrame();

if (!framed) {
	const reportError = Sentry.reactErrorHandler();
	createRoot(document.querySelector('#root')!, {
		// Uncaught errors already reach Sentry's global handler, but errors caught by an error boundary (ex. the router's) don't
		onCaughtError: import.meta.env.PROD
			? (error, info) => {
					if (!(info.errorBoundary instanceof SceneBoundary)) {
						reportError(error, info);
					}
				}
			: undefined,
	}).render(
		<StrictMode>
			<StudioTheme>
				<RouterProvider router={router} />
				{/* Keep update notifications available when the router replaces the app with the crash screen. */}
				<Toasts onReady={flushPendingToasts} />
			</StudioTheme>
		</StrictMode>,
	);
}

// Keep the prerendered shell until the first route renders, then fade in the app, see `app-shell.tsx`.
const removeAppShell = router.subscribe('onRendered', () => {
	removeAppShell();
	const shell = document.querySelector('[data-app-shell]');
	const root = document.querySelector<HTMLElement>('#root');
	if (!shell || !root) {
		return;
	}
	const onScreen =
		document.visibilityState === 'visible' &&
		// Phones skip the shell
		shell.checkVisibility() &&
		(!STUDIO_DESKTOP || document.documentElement.dataset['shellRevealed'] !== undefined);
	if (!onScreen || reducesMotion()) {
		shell.remove();
		return;
	}
	// Give the nearly invisible app a paint before starting the transition. Otherwise WebKit can spend the first part
	// of the fade painting the app instead of showing it.
	root.dataset['fade'] = 'start';
	const fadeIn = () => {
		root.dataset['fade'] = 'end';
		let done = false;
		const finish = () => {
			if (!done) {
				done = true;
				delete root.dataset['fade'];
				shell.remove();
			}
		};
		// No transition starts when motion is reduced, and a hidden page may never finish one
		void Promise.allSettled(root.getAnimations().map((animation) => animation.finished)).then(finish);
		setTimeout(finish, 1000);
	};
	requestAnimationFrame(() => void requestAnimationFrame(fadeIn));
});

// The window starts hidden and is shown once it's restored, then revealed after the first page paints, see
// `window_state.rs`. Animation frames only run once it's shown, the second one is after the first page painted.
// The app shell in `index.html` already revealed it when it could, see `app-shell.tsx`.
if (STUDIO_DESKTOP && document.documentElement.dataset['shellRevealed'] === undefined) {
	void getCurrentWindow().show();
	const unsubscribe = router.subscribe('onRendered', () => {
		unsubscribe();
		requestAnimationFrame(() => {
			requestAnimationFrame(() => void invoke('reveal_window'));
		});
	});
}
