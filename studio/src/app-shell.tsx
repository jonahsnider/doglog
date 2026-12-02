import { generateThemeCSS } from '@astryxdesign/core/theme';
import * as stylex from '@stylexjs/stylex';
import { renderToStaticMarkup } from 'react-dom/server';
import { frameStyles } from '@/app-frame-styles';
import { mobileLayoutQuery } from '@/lib/mobile-layout';
import { studioTheme } from '@/theme/studio-astryx-theme';
import { defaultThemeColorCss } from '@/theme/theme-color';

/**
 * Before the app's script loads, `index.html` shows the frame's shape, the sidebar and page containers without content,
 * so the window paints right away. The app removes it once its first route renders, see `main.tsx`. Builds render it from the frame's own styles,
 * see `appShellPlugin()` in `vite.config.ts`.
 */
function AppShell() {
	return (
		// The app's theme is scoped to this attribute, which `<Theme>` adds once the app renders
		<div data-app-shell="" data-astryx-theme={studioTheme.name} aria-hidden>
			<div {...stylex.props(frameStyles.frame, frameStyles.webFrame)}>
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
 * Reads their stored values directly, keep the keys and defaults in sync with `sidebar.ts` and `entry-browser.tsx`.
 */
function applySavedLayout(shell: HTMLElement): void {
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
	// Dashboards and Tuning have the entry browser at the end, or its rail when it's closed. `/` opens a dashboard.
	if (/^\/(?:dashboards\/[^/]+|tuning)?\/?$/u.test(location.pathname)) {
		if (read('entry-browser-open') === false) {
			shell.dataset['entryBrowserRail'] = '';
		} else {
			const width = read('entry-browser-width');
			shell.style.setProperty('--app-shell-entry-browser', `${typeof width === 'number' ? width : 320}px`);
		}
	}
}

// The shell's own parts. Its containers reuse the frame's styles, so their CSS is already in the app's stylesheet.
const shellCss = `
[data-app-shell]{position:fixed;inset:0;z-index:1}
[data-app-shell-sidebar]{flex-shrink:0;width:var(--sidebar-width)}
[data-sidebar-collapsed] [data-app-shell-sidebar]{width:var(--sidebar-width-icon)}
[data-app-shell] [data-app-shell-page]{margin-right:calc(var(--app-shell-entry-browser,0px) + 0.375rem)}
[data-entry-browser-rail] [data-app-shell-page]{margin-right:calc(var(--sidebar-width-icon) + 0.375rem)}
@media ${mobileLayoutQuery}{[data-app-shell]{display:none}}
`;

/** The shell's markup, placed after `#root`, and its stylesheet: the shell's parts, the app's theme, and the default palette */
export function renderAppShell(): { html: string; css: string } {
	const { component } = generateThemeCSS(studioTheme);
	return {
		html: `${renderToStaticMarkup(<AppShell />)}<script>(${applySavedLayout.toString()})(document.currentScript.previousElementSibling)</script>`,
		// In the lowest layer, so the saved palette the head script adds, which has no layer, takes precedence
		css: `@layer reset{${defaultThemeColorCss()}}@layer astryx-theme{${component}}${shellCss}`,
	};
}
