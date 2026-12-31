import { unitPreferences } from '@doglog/dashboards/data/unit-preferences';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import * as z from 'zod';
import { cloudAccountStore, teamDefaultsStore } from '@/cloud/session';
import { createPersistedAtom } from '@/lib/persisted-store';
import {
	defaultThemePreset,
	type ThemePreset,
	themePresets,
	themes,
	visualizationPalettes,
} from '@doglog/dashboards/theme/choices';
import { applyThemeColor, defaultCustomColor, themeColors, themeColorVariable } from '@/theme/theme-color';
import { plugins } from '../src-tauri/tauri.conf.json';

const hexColorSchema = z.string().regex(/^#[\da-f]{6}$/iu);
const releaseChannelSchema = z.enum(['stable', 'nightly', 'dev']);
export const releaseChannels = releaseChannelSchema.options;

// Release builds put their default update feed in the bundled Tauri config.
export const installedReleaseChannel = releaseChannelSchema.parse(plugins.updater.endpoints[0]?.split('/').at(-2));

const settingsSchema = z.object({
	/** Device preferences while signed out. */
	units: unitPreferences.catch({}),
	theme: z.enum(themes).catch('system'),
	/** The chosen theme color preset, `null` until the user picks one, which uses `defaultThemePreset` */
	themePreset: z.enum(themePresets).nullable().catch(null),
	/** Hex color that the Custom preset's color scheme is generated from */
	themeColor: hexColorSchema.catch(defaultCustomColor),
	/**
	 * The team the FRC Colors preset is for and its colors from frc-colors.com, `null` colors if it has none. Cached so
	 * they work offline, see `syncTeamColors()`.
	 */
	frcColors: z
		.object({
			teamNumber: z.number(),
			colors: z.object({ primary: hexColorSchema, secondary: hexColorSchema }).nullable(),
		})
		.nullable()
		.catch(null),
	/** Whether to use high contrast colors even when the system doesn't ask for more contrast */
	highContrast: z.boolean().catch(false),
	visualizationPalette: z.enum(visualizationPalettes).catch('default'),
	/** Whether to reduce motion even when the system doesn't ask to, see `reducesMotion()` */
	reduceMotion: z.boolean().catch(false),
	/** Whether to use a solid window frame even when the system doesn't ask to reduce transparency */
	reduceTransparency: z.boolean().catch(false),
	/** Local sharing name, used when signed out of Cloud */
	name: z.string().catch(''),
	/** Team number or IP address, blank to use the Cloud team's default. Connecting uses `robotTargetStore`. */
	robotTarget: z.string().catch(''),
	alwaysAllowRobotConnections: z.boolean().catch(false),
	/** Coalesce updates from live topics that aren't used on a dashboard */
	reduceLiveBandwidth: z.boolean().catch(false),
	/** Whether media keys and the OS's media controls control log playback */
	mediaControls: z.boolean().catch(false),
	/** Desktop update feed, or null to follow the installed build's channel */
	releaseChannel: releaseChannelSchema.nullable().catch(null),
	/** Whether the timeline bar shows when alerts were active */
	timelineAlerts: z.boolean().catch(true),
	/** Whether long disabled stretches are compressed on the timeline and fast-forwarded through during playback */
	timelineCompress: z.boolean().catch(true),
	/** Whether the timeline bar shows when the robot's alliance hub was active in 2026 matches */
	timelineShifts: z.boolean().catch(true),
	/** Whether the system uses natural scrolling, for browsers that don't report it, see `reportsNaturalScrolling` */
	naturalScrolling: z.boolean().catch(true),
});

export type Settings = z.infer<typeof settingsSchema>;

/** WebKit reports whether each scroll uses natural scrolling, so the setting is only needed elsewhere */
export const reportsNaturalScrolling =
	typeof WheelEvent !== 'undefined' && 'webkitDirectionInvertedFromDevice' in WheelEvent.prototype;

/** The desktop app shows a native backdrop through the window frame, so reducing transparency only matters there */
export const hasFrostedFrame = STUDIO_DESKTOP && '__DOGLOG_FROSTED_FRAME__' in window;
/** Whether the window's backdrop is tinted natively with the theme's colors, instead of by the frame's background */
export const hasNativeBackdrop = hasFrostedFrame && '__DOGLOG_NATIVE_BACKDROP__' in window;

/**
 * Use `settingsStore.get()` to read settings outside React, ex. when connecting to a robot.
 * `index.html` also reads the theme from this storage key before render, keep them in sync.
 * @public
 */
export const settingsStore = createPersistedAtom('settings', settingsSchema, settingsSchema.parse({}));

/** The account's units, or the setting's when signed out */
export const preferredUnitsStore = createAtom(() => cloudAccountStore.get()?.units ?? settingsStore.get().units);

export function usePreferredUnits() {
	return useSelector(preferredUnitsStore);
}

export function useSettings(): Settings {
	return useSelector(settingsStore);
}

export function updateSettings(changes: Partial<Settings>): void {
	settingsStore.set((settings) => ({ ...settings, ...changes }));
}

/**
 * The robot connection target, from the setting or, while it's blank, the Cloud team's default team number.
 * Use `getRobotHost()` to get the NT server host.
 */
export const robotTargetStore = createAtom(() => {
	const target = settingsStore.get().robotTarget.trim();
	const teamNumber = teamDefaultsStore.get()?.teamNumber ?? null;
	return target === '' && teamNumber !== null ? String(teamNumber) : target;
});

export function useRobotTarget(): string {
	return useSelector(robotTargetStore);
}

/** The color mode the theme setting resolves to, following the OS color scheme for `system` */
export const colorModeStore = createAtom<'light' | 'dark'>('light');

/**
 * Sync the root classes, palette, and browser chrome or native backdrop with the appearance settings and OS color scheme
 */
export function syncTheme(): void {
	if (import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1') {
		document.documentElement.dataset['mobileRenderer'] = 'Android' in window ? 'android' : 'ios';
	}
	const darkQuery = matchMedia('(prefers-color-scheme: dark)');
	const chromeColor = STUDIO_DESKTOP ? null : document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
	const forcedColors =
		STUDIO_DESKTOP && navigator.userAgent.includes('Windows') ? matchMedia('(forced-colors: active)') : null;
	const syncChrome = () => {
		const style = getComputedStyle(document.documentElement);
		const background = style.getPropertyValue(themeColorVariable('--color-background-body')).trim();
		if (chromeColor) {
			chromeColor.content = background;
		}
		if (forcedColors) {
			void invoke('set_title_bar_colors', {
				background: forcedColors.matches ? null : background,
				text: forcedColors.matches ? null : style.getPropertyValue(themeColorVariable('--color-text-primary')).trim(),
			});
		}
	};
	forcedColors?.addEventListener('change', syncChrome);
	let appliedTheme: Settings['theme'] | undefined;
	let appliedBackdrop: string | undefined;
	let appliedPresetInputs: string | undefined;
	let appliedThemePreset: ThemePreset | undefined;
	let appliedHighContrast: boolean | undefined;
	let appliedVisualizationPalette: Settings['visualizationPalette'] | undefined;
	const applyTheme = () => {
		const {
			theme,
			themeColor,
			frcColors,
			themePreset: chosenThemePreset,
			highContrast,
			visualizationPalette,
			reduceMotion,
			reduceTransparency,
		} = settingsStore.get();
		const themePreset = chosenThemePreset ?? defaultThemePreset;
		const presetInputs = { themeColor, teamColors: frcColors?.colors ?? null };
		const dark = theme === 'dark' || (theme === 'system' && darkQuery.matches);
		const mode = dark ? 'dark' : 'light';
		const modeChanged = colorModeStore.get() !== mode;
		document.documentElement.classList.toggle('dark', dark);
		colorModeStore.set(mode);
		// The window's native backdrop follows the window's appearance, not the page's
		if (STUDIO_DESKTOP && theme !== appliedTheme) {
			void getCurrentWindow().setTheme(theme === 'system' ? null : theme);
			appliedTheme = theme;
		}
		document.documentElement.classList.toggle('reduce-motion', reduceMotion);
		document.documentElement.classList.toggle('reduce-transparency', reduceTransparency);
		// Other settings changes, ex. typing a robot target, don't need the colors regenerated
		const colorsChanged =
			JSON.stringify(presetInputs) !== appliedPresetInputs ||
			themePreset !== appliedThemePreset ||
			highContrast !== appliedHighContrast ||
			visualizationPalette !== appliedVisualizationPalette;
		if (colorsChanged) {
			applyThemeColor(presetInputs, themePreset, highContrast, visualizationPalette);
			appliedPresetInputs = JSON.stringify(presetInputs);
			appliedThemePreset = themePreset;
			appliedHighContrast = highContrast;
			appliedVisualizationPalette = visualizationPalette;
		}
		if ((chromeColor || forcedColors) && (modeChanged || colorsChanged)) {
			syncChrome();
		}
		if (hasNativeBackdrop) {
			const { tokens } = themeColors(presetInputs, dark, highContrast, themePreset);
			const backdrop = {
				body: tokens['--color-background-body']!,
				surface: tokens['--color-background-surface']!,
				dark,
			};
			const key = JSON.stringify(backdrop);
			if (key !== appliedBackdrop) {
				appliedBackdrop = key;
				void invoke('set_window_backdrop', backdrop);
				// The app shell tints the backdrop with these before the app loads, see `app-shell.tsx`
				try {
					localStorage.setItem(`doglog-studio:window-backdrop-${dark ? 'dark' : 'light'}`, key);
				} catch {}
			}
		}
	};

	applyTheme();
	darkQuery.addEventListener('change', applyTheme);
	settingsStore.subscribe(applyTheme);
}
