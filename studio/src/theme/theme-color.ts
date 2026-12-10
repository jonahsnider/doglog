// oxlint-disable max-lines -- Every preset's colors are generated together, from the same seeds and tones
import { embedded } from '@/embed/mode';
import {
	type ThemePalette,
	type ThemePaletteInput,
	generateTonalPalette,
	themePalette,
} from '@astryxdesign/core/palette';
import {
	formatHex,
	modeLrgb,
	modeOklch,
	modeRgb,
	useMode as registerMode,
	wcagContrast,
	wcagLuminance,
} from 'culori/fn';
import { statusSeeds, team581Palette, team581Seeds } from '@team581/astryx-theme/colors';
import { defaultThemePreset, type ThemePreset, type VisualizationPalette } from '@doglog/dashboards/theme/choices';
import { seriesPaletteVariables, shade } from '@/theme/series-palette';

/** The DogLog preset's maroon accent, Team 581's */
export const defaultThemeColor = team581Seeds.accent;

/** Default for the Custom preset, `hsl(20deg 12% 9.8%)` */
export const defaultCustomColor = '#1c1816';

const frogLogGreen = '#79b748';

/**
 * HogLog's colors in each mode, from MD3's tonal spot scheme (2025 spec) for `#ffbbcc`: its primary as the accent, its
 * secondary container for selected items, and neutrals as tinted as its surfaces, near gray in dark mode
 */
const hogLog = {
	light: { accent: '#894d5e', neutral: '#f4c1cd', selected: '#ffd9e1' },
	dark: { accent: '#f4b6c5', neutral: '#847376', selected: '#4e343b' },
};

registerMode(modeRgb);
registerMode(modeLrgb);
const oklch = registerMode(modeOklch);

/**
 * A gray with a color's hue and lightness, for a neutral seed: the color at no more than 0.018 OKLCH chroma, the tint of
 * Astryx's warm and cool neutral profiles. Astryx's neutral ramp takes its hue and chroma from the seed.
 */
function tintedGray(color: string): string {
	const { l, c, h } = oklch(color)!;
	return formatHex({ mode: 'oklch', l, c: Math.min(c, 0.018), h });
}

const recipe = 'astryx-oklch-v2';

/** A team's primary and secondary colors from frc-colors.com */
export interface TeamColors {
	primary: string;
	secondary: string;
}

/** The colors the Custom and FRC Colors presets are generated from, `null` team colors when there are none */
export interface PresetInputs {
	themeColor: string;
	teamColors: TeamColors | null;
}

/** The seeds of each preset's Astryx palette in a color mode */
const presetSeeds: Record<ThemePreset, (inputs: PresetInputs, dark: boolean) => ThemePaletteInput> = {
	doglog: () => team581Seeds,
	// match13.com's blue accents and icy panels in light mode, its sky-400 on navy cards in dark mode
	match13: (_, dark) =>
		dark
			? { accent: '#29a3f6', neutral: '#111827', ...statusSeeds, recipe }
			: { accent: '#135ab0', neutral: '#e2efff', ...statusSeeds, recipe },
	froglog: () => ({ accent: frogLogGreen, neutral: tintedGray(frogLogGreen), ...statusSeeds, recipe }),
	hoglog: (_, dark) => {
		const { accent, neutral } = hogLog[dark ? 'dark' : 'light'];
		return { accent, neutral, ...statusSeeds, recipe };
	},
	// Untinted grays, so only status, series, and error colors have a hue
	neutral: () => ({ accent: '#5e5e5e', neutral: '#6b6b6b', ...statusSeeds, recipe }),
	// The team's primary as the accent, or DogLog's colors until it has some
	'frc-colors': ({ teamColors }) =>
		teamColors
			? { accent: teamColors.primary, neutral: tintedGray(teamColors.primary), ...statusSeeds, recipe }
			: team581Seeds,
	custom: ({ themeColor }) => ({ accent: themeColor, neutral: tintedGray(themeColor), ...statusSeeds, recipe }),
};

/** Generated palettes by their seeds, since the settings' previews ask for every preset's on each render */
const palettes = new Map<string, ThemePalette>();
function cachedPalette(seeds: ThemePaletteInput): ThemePalette {
	const key = JSON.stringify(seeds);
	let palette = palettes.get(key);
	if (!palette) {
		// Dragging the custom color's picker makes a palette for each color it passes
		if (palettes.size > 32) {
			palettes.clear();
		}
		palette = themePalette(seeds);
		palettes.set(key, palette);
	}
	return palette;
}

/** FrogLog's soft stream blue, for selected items instead of a tint of its green */
const frogLogBlue = generateTonalPalette({
	recipe,
	modeStrategy: 'light-and-dark',
	families: [{ id: 'blue', seed: '#9ed8f7' }],
}).palette['blue']!;

/**
 * Make text, icons, and borders stronger on the palette's neutral ramp, as Astryx's tone-based color generator does
 * for high contrast: secondary text and icons 10 stops toward contrast, the translucent border twice as opaque, and the
 * emphasized border from mid-scale toward contrast until it reaches 3:1 on surfaces. Primary text is already black or
 * white.
 */
function applyHighContrast(tokens: Record<string, string>, neutralSeed: string, dark: boolean): void {
	const ramp: Record<number, string> = generateTonalPalette({
		recipe,
		neutralProfile: 'custom',
		modeStrategy: 'light-and-dark',
		families: [{ id: 'neutral', seed: neutralSeed, kind: 'neutral' }],
	}).palette['neutral']![dark ? 'dark' : 'light']!;
	const stops = Object.keys(ramp).map(Number);
	// Text darkens in light mode and lightens in dark mode
	const toward = dark ? 1 : -1;

	for (const token of ['--color-text-secondary', '--color-icon-secondary']) {
		// The palette generates its ramp with its other seeds, so it's close to this one but not always equal
		const distance = (stop: number) => Math.abs(wcagLuminance(ramp[stop]!) - wcagLuminance(tokens[token]!));
		const nearest = stops.reduce((closest, stop) => (distance(stop) < distance(closest) ? stop : closest));
		tokens[token] = ramp[Math.min(100, Math.max(0, nearest + 10 * toward))]!;
	}

	const border = tokens['--color-border']!;
	const alpha = Number.parseInt(border.slice(7), 16) * 2;
	tokens['--color-border'] = `${border.slice(0, 7)}${alpha.toString(16).padStart(2, '0')}`;

	const surfaces = [tokens['--color-background-body']!, tokens['--color-background-surface']!];
	const readable = (stop: number) => surfaces.every((surface) => wcagContrast(ramp[stop]!, surface) >= 3);
	let stop = 50;
	while (!readable(stop) && stop !== (dark ? 100 : 0)) {
		stop += 5 * toward;
	}
	tokens['--color-border-emphasized'] = ramp[stop]!;
}

export interface ThemeColors {
	/** Astryx color tokens */
	tokens: Record<string, string>;
	/** Secondary text on parts with tinted backgrounds, ex. selected items, by `part` and style key */
	lifts: Record<string, Record<string, string>>;
}

/** A preset's Astryx colors in a color mode, at standard or high contrast, generated from its seeds */
export function themeColors(
	inputs: PresetInputs,
	dark: boolean,
	highContrast: boolean,
	preset: ThemePreset,
): ThemeColors {
	const seeds = presetSeeds[preset](inputs, dark);
	// DogLog's seeds use Team 581's own palette, which replaces dark mode's neutrals generated from its seeds
	const palette = seeds === team581Seeds ? team581Palette : cachedPalette(seeds);
	const mode = dark ? 'dark' : 'light';
	const tokens = Object.fromEntries(
		Object.entries(palette.tokens).map(([token, values]) => [token, values[dark ? 1 : 0]]),
	);
	if (preset === 'froglog') {
		tokens['--color-accent-muted'] = frogLogBlue[mode]![dark ? 30 : 85]!;
	}
	if (preset === 'match13') {
		// match13.com's sticky headers in light mode and panels in dark mode
		tokens['--color-accent-muted'] = dark ? '#273e55' : '#cddff8';
	}
	if (preset === 'hoglog') {
		tokens['--color-accent-muted'] = hogLog[mode].selected;
	}
	if (preset === 'frc-colors' && inputs.teamColors) {
		// The team's secondary for selected items, at FrogLog's tones. Near grays, ex. a black secondary, stay gray.
		const { secondary } = inputs.teamColors;
		tokens['--color-accent-muted'] = shade(secondary, dark ? 30 : 85, oklch(secondary)!.c <= 0.018);
	}
	if (highContrast) {
		applyHighContrast(tokens, seeds.neutral!, dark);
	}

	// Lifted text keeps its own contrast, unless high contrast made secondary text stronger still
	const secondary = tokens['--color-text-secondary']!;
	const stronger = (color: string) => (dark === wcagLuminance(color) > wcagLuminance(secondary) ? color : secondary);
	const lifts = Object.fromEntries(
		Object.entries(liftedParts).map(([part, styles]) => [
			part,
			Object.fromEntries(
				styles.map((style) => {
					const lift = palette.components[part]?.[style]?.[`@${mode}`]?.['--color-text-secondary'];
					return [style, typeof lift === 'string' ? stronger(lift) : secondary];
				}),
			),
		]),
	);
	return { tokens, lifts };
}

// Read from the Team 581 palette, which its package ships precomputed, rather than generating a palette at startup
/** The color tokens every generated palette sets, which Studio's Astryx theme reads from CSS variables */
export const themeColorTokenNames = Object.keys(team581Palette.tokens);

/** The parts and style keys whose secondary text palettes lift */
export const liftedParts: Record<string, string[]> = Object.fromEntries(
	Object.entries(team581Palette.components).map(([part, styles]) => [part, Object.keys(styles)]),
);

/** The variable Studio's Astryx theme reads a generated color token from, ex. `--studio-color-accent` */
export const themeColorVariable = (token: string) => `--studio-${token.slice(2)}`;

/** The variable Studio's Astryx theme reads a part's lifted secondary text from, ex. `--studio-lift-item-selected` */
export const liftVariable = (part: string, style: string) => `--studio-lift-${part}-${style.replace(':', '-')}`;

const testModeSeed = '#8b5cf6';

/** Generate the preset's colors as CSS variable declarations, with test mode, which Astryx has no token for */
export function themeColorVariables(
	inputs: PresetInputs,
	dark: boolean,
	highContrast: boolean,
	preset: ThemePreset,
): string {
	const { tokens, lifts } = themeColors(inputs, dark, highContrast, preset);
	return [
		...Object.entries(tokens).map(([token, value]) => `${themeColorVariable(token)}:${value};`),
		...Object.entries(lifts).flatMap(([part, styles]) =>
			Object.entries(styles).map(([style, value]) => `${liftVariable(part, style)}:${value};`),
		),
		// Lighter in dark mode, like Astryx's fills
		`--test-mode:${dark ? shade(testModeSeed, 70) : testModeSeed};`,
	].join('');
}

/**
 * Stylesheet with the colors generated for the color settings. High contrast also applies when the system asks for more
 * contrast, like Astryx's own contrast adaptations.
 */
function themeColorCss(
	inputs: PresetInputs,
	highContrast: boolean,
	preset: ThemePreset,
	visualizationPalette: VisualizationPalette,
): string {
	const variables = (dark: boolean, high: boolean) =>
		themeColorVariables(inputs, dark, high, preset) + seriesPaletteVariables(visualizationPalette, dark);
	// Doubled selectors win over `index.css` regardless of which stylesheet loads last
	const css = (high: boolean) => `:root:root{${variables(false, high)}}:root.dark{${variables(true, high)}}`;
	return highContrast ? css(true) : `${css(false)}@media (prefers-contrast: more){${css(true)}}`;
}

/** The palette for the default color settings, which the app shell paints with before the app loads, see `app-shell.tsx` */
export function defaultThemeColorCss(): string {
	return themeColorCss({ themeColor: defaultCustomColor, teamColors: null }, false, defaultThemePreset, 'default');
}

export interface ThemePreviewColors {
	surface: string;
	sidebar: string;
	bar: string;
	border: string;
	primary: string;
	accent: string;
	/**
	 * The theme color swatch's gradient, a tint to a shade of the accent. The accent and its muted tint are too far apart in
	 * tone for a smooth gradient, so both ends come from the accent's ramp at closer tones.
	 */
	swatch: [string, string];
}

export function themePreviewColors(
	preset: ThemePreset,
	inputs: PresetInputs,
	dark: boolean,
	highContrast: boolean,
): ThemePreviewColors {
	const { tokens } = themeColors(inputs, dark, highContrast, preset);
	return {
		surface: tokens['--color-background-surface']!,
		sidebar: tokens['--color-background-body']!,
		bar: tokens['--color-background-muted']!,
		border: tokens['--color-border']!,
		primary: tokens['--color-accent']!,
		accent: tokens['--color-accent-muted']!,
		swatch: [shade(tokens['--color-accent']!, dark ? 30 : 80), shade(tokens['--color-accent']!, dark ? 70 : 40)],
	};
}

/** `index.html` applies the cached stylesheet from this key before render to avoid a flash of the default colors, keep them in sync */
const cssStorageKey = 'doglog-studio:theme-color-css';

/** Apply a preset and cache generated colors for `index.html` to use on the next load */
export function applyThemeColor(
	inputs: PresetInputs,
	preset: ThemePreset,
	highContrast: boolean,
	visualizationPalette: VisualizationPalette,
): void {
	const css = themeColorCss(inputs, highContrast, preset, visualizationPalette);

	// `index.html` may have added this element already
	let style = document.querySelector<HTMLStyleElement>('#theme-color');
	if (style === null) {
		style = document.createElement('style');
		style.id = 'theme-color';
		document.head.append(style);
	}
	style.textContent = css;
	// Embeds keep nothing on the device, see the embedding spec
	if (embedded) {
		return;
	}

	try {
		localStorage.setItem(cssStorageKey, css);
	} catch {
		// Storage can be full or disabled, the colors just flash on the next load
	}
}
