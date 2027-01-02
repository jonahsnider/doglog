import { generateThemeCSS } from '@astryxdesign/core/theme';
import * as stylex from '@stylexjs/stylex';
import { renderToStaticMarkup } from 'react-dom/server';
import { frameStyles } from '@/app-frame-styles';
import { mobileLayoutQuery } from '@/lib/mobile-layout';
import { studioTheme } from '@/theme/studio-astryx-theme';
import { defaultThemeColorCss } from '@/theme/theme-color';

/**
 * Before the app's script loads, `index.html` shows the frame's shape, the sidebar and page containers without content,
 * so the window paints right away. Its containers line up with the app's, which fades in over it once the first route
 * renders, see `main.tsx`. Builds render it from the frame's own styles, see
 * `appShellPlugin()` in `vite.config.ts`.
 */
function AppShell() {
	return (
		// The app's theme is scoped to this attribute, which `<Theme>` adds once the app renders
		<div data-app-shell="" data-astryx-theme={studioTheme.name} aria-hidden>
			{/* `data-app-frame` lets the desktop app's frosted frame rules in `index.css` apply to the shell too */}
			<div data-app-frame="" {...stylex.props(frameStyles.frame, !STUDIO_DESKTOP && frameStyles.webFrame)}>
				<div {...stylex.props(frameStyles.body)}>
					<div data-app-shell-sidebar="" />
					<div data-app-shell-page="" {...stylex.props(frameStyles.main, frameStyles.page)} />
				</div>
			</div>
		</div>
	);
}

/**
 * Matches the shell to the layout the sidebar and entry browser saved, runs as the page parses so the first paint has it.
 * Reads their stored values directly, keep the keys and defaults in sync with `sidebar.ts`, `entry-browser.tsx`,
 * `last-page.ts`, and `restoring-live.ts`.
 *
 * In the desktop app it also sets up the window the way `main.tsx` and `settings.ts` would, then shows and reveals it
 * once the shell paints, see `window_state.rs`.
 */
function applySavedLayout(shell: HTMLElement, desktop: boolean, mobileQuery: string): void {
	// oxlint-disable-next-line unicorn/consistent-function-scoping -- The page runs this function's source on its own
	const read = (key: string): unknown => {
		try {
			return JSON.parse(localStorage.getItem(`doglog-studio:${key}`) ?? 'null');
		} catch {
			return null;
		}
	};
	if (read('sidebar-collapsed') === true) {
		shell.dataset['sidebarCollapsed'] = '';
	}
	// The desktop app's start page reopens the last page
	const lastPage = desktop && location.pathname === '/' ? read('last-page') : undefined;
	const page = typeof lastPage === 'string' ? lastPage.replace(/[?#].*$/u, '') : location.pathname;
	// Dashboards have the entry browser at the end, or its rail when it's closed. `/` opens a dashboard.
	if (/^\/(?:dashboards\/[^/]+)?\/?$/u.test(page)) {
		if (read('entry-browser-open') === false) {
			shell.dataset['entryBrowserRail'] = '';
		} else {
			const width = read('entry-browser-width');
			shell.style.setProperty('--app-shell-entry-browser', `${typeof width === 'number' ? width : 320}px`);
		}
		// The timeline keeps its place while the first window restores its live session
		if (
			desktop &&
			window['__TAURI_INTERNALS__']?.metadata.currentWindow.label === 'main' &&
			read('live-session') === true
		) {
			shell.dataset['timeline'] = '';
		}
	}
	if (!desktop) {
		return;
	}

	const root = document.documentElement;
	if ('__DOGLOG_FROSTED_FRAME__' in window) {
		root.dataset['frostedFrame'] = '';
	}
	const nativeBackdrop = '__DOGLOG_NATIVE_BACKDROP__' in window;
	if (nativeBackdrop) {
		root.dataset['nativeBackdrop'] = '';
	}
	const internals = window['__TAURI_INTERNALS__'];
	const dark = root.classList.contains('dark');
	// The native backdrop is tinted with colors `settings.ts` saved, without them it would change color once the app
	// loads, so the app reveals the window itself as before
	const backdrop = nativeBackdrop ? read(`window-backdrop-${dark ? 'dark' : 'light'}`) : undefined;
	if (internals === undefined || backdrop === null || matchMedia(mobileQuery).matches) {
		return;
	}
	root.dataset['shellRevealed'] = '';
	if (backdrop !== undefined) {
		void internals.invoke('set_window_backdrop', backdrop);
	}
	void internals.invoke('plugin:window|show', { label: internals.metadata.currentWindow.label });
	// Let the webview paint the shell, then reveal it before app startup can delay the next animation frame.
	requestAnimationFrame(() => {
		setTimeout(() => {
			void internals.invoke('reveal_window');
		}, 0);
	});
}

declare global {
	interface Window {
		/** Tauri's IPC, which `@tauri-apps/api` wraps. The shell runs before the app's script, so it calls it directly. */
		__TAURI_INTERNALS__?: {
			invoke: (command: string, args?: object) => Promise<unknown>;
			metadata: { currentWindow: { label: string } };
		};
	}
}

// The shell's own parts. Its containers reuse the frame's styles, so their CSS is already in the app's stylesheet.
// The app fades in over it, see `main.tsx`. Its frame matches the shell's, and in the desktop app both are transparent,
// so only their content fades. Start just above zero so WebKit can paint the app's layer before the fade starts.
// Astryx's entrance easing changes the opacity within a frame or two, which looks instant on slow frames.
const shellCss = `
[data-app-shell]{position:fixed;inset:0}
#root[data-fade]{position:relative;z-index:1;will-change:opacity}
#root[data-fade='start']{opacity:0.01}
#root[data-fade='end']{transition:opacity calc(var(--duration-fast-min) * var(--motion-scale)) ease-out}
[data-app-shell-sidebar]{flex-shrink:0;width:var(--sidebar-width)}
[data-sidebar-collapsed] [data-app-shell-sidebar]{width:var(--sidebar-width-icon)}
[data-app-shell] [data-app-shell-page]{margin-right:calc(var(--app-shell-entry-browser,0px) + 0.375rem)}
[data-entry-browser-rail] [data-app-shell-page]{margin-right:calc(var(--sidebar-width-icon) + 0.375rem)}
[data-timeline] [data-app-shell-page]{margin-bottom:calc(3.5rem + 0.375rem)}
@media ${mobileLayoutQuery}{[data-app-shell]{display:none}}
`;

/** The shell's markup, placed after `#root`, and its stylesheet: the shell's parts, the app's theme, and the default palette */
export function renderAppShell(): { html: string; css: string } {
	const { component } = generateThemeCSS(studioTheme);
	const args = [STUDIO_DESKTOP, mobileLayoutQuery].map((arg) => JSON.stringify(arg)).join(',');
	return {
		html: `${renderToStaticMarkup(<AppShell />)}<script>(${applySavedLayout.toString()})(document.currentScript.previousElementSibling,${args})</script>`,
		// In the lowest layer, so the saved palette the head script adds, which has no layer, takes precedence
		css: `@layer reset{${defaultThemeColorCss()}}@layer astryx-theme{${component}}${shellCss}`,
	};
}
