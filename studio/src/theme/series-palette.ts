import { generateTonalPalette } from '@astryxdesign/core/palette';
import { resolveThemeTokens } from '@astryxdesign/core/theme/tokens';
import { chartCount, type VisualizationPalette } from '@doglog/dashboards/theme/choices';

const dataColors = {
	light: resolveThemeTokens(null, { mode: 'light' }),
	dark: resolveThemeTokens(null, { mode: 'dark' }),
};

/** Astryx's categorical data colors, in its order */
export const categoricalColors = [
	'blue',
	'orange',
	'purple',
	'green',
	'pink',
	'cyan',
	'red',
	'teal',
	'brown',
	'indigo',
] as const;

/** An Astryx data color, ex. `categorical-blue`, as `#rrggbb` */
export const dataColor = (name: string, dark: boolean) =>
	dataColors[dark ? 'dark' : 'light'][`--color-data-${name}`]!.toLowerCase();

// Keep the original five slots stable for saved bindings. Purple needs a lighter shade on dark panes.
function defaultSeries(dark: boolean) {
	const purple = dataColor('categorical-purple', dark);
	return [
		...['blue', 'orange', 'green', 'pink', 'teal'].map((name) => dataColor(`categorical-${name}`, dark)),
		dark ? shade(purple, 70) : purple,
		shade('#d6b200', dark ? 80 : 50),
		shade('#858585', dark ? 80 : 15),
		dataColor('categorical-red', dark),
	];
}

// Fixed light and dark palettes checked under color vision simulation.
// Don't harmonize them with the theme: it could bring two colors closer together again.
export const seriesPaletteColors = {
	default: {
		light: defaultSeries(false),
		dark: defaultSeries(true),
	},
	protan: {
		light: ['#2f86ff', '#8b9c00', '#040062', '#032800', '#c73f68', '#4300ec', '#bb4900', '#00000c', '#7d978a'],
		dark: ['#b306fa', '#ffff00', '#6ffbfe', '#b8663d', '#f54078', '#00b2ff', '#28b30b', '#faffd7', '#5eae99'],
	},
	deutan: {
		light: ['#c77c02', '#0100fb', '#514942', '#000046', '#a879ff', '#a72000', '#ba1389', '#000000', '#93938b'],
		dark: ['#ffff00', '#0064ff', '#6d7556', '#ffffff', '#05d0ff', '#f03d00', '#088482', '#ddbe95', '#cc96ad'],
	},
	tritan: {
		light: ['#ff0100', '#0097c4', '#620001', '#001600', '#96909d', '#f22ffa', '#066000', '#0000ff', '#2e0146'],
		dark: ['#e30000', '#0c8238', '#ffc8f7', '#dafd28', '#9735ff', '#ff50d4', '#6affff', '#a097ff', '#949500'],
	},
} satisfies Record<VisualizationPalette, Record<'light' | 'dark', readonly string[]>>;

/** CIE lightness (0 to 100) of a `#rrggbb` color, which the stops of Astryx's ramps follow */
function lightness(color: string): number {
	const [red, green, blue] = [1, 3, 5].map((index) => {
		const channel = Number.parseInt(color.slice(index, index + 2), 16) / 255;
		return channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
	});
	const luminance = 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
	return luminance > 216 / 24_389 ? 116 * Math.cbrt(luminance) - 16 : (luminance * 24_389) / 27;
}

/**
 * A shade of a color from the Astryx ramp grown from it, by stop: 0 is black, 100 is white. Grays and `neutral` colors
 * grow a neutral ramp, which keeps their tint instead of taking on a hue.
 */
export function shade(color: string, stop: number, neutral = /^#(\w\w)\1\1$/u.test(color)): string {
	return generateTonalPalette({
		recipe: 'astryx-oklch-v2',
		modeStrategy: 'light-only',
		...(neutral ? { neutralProfile: 'custom' } : {}),
		families: [{ id: 'color', seed: color, ...(neutral ? { kind: 'neutral' } : {}) }],
	}).palette['color']!.light![stop]!;
}

/** A darker shade two stops from a series fill, or lighter for fills near black, so outlines don't collapse to black */
export function seriesOutline(color: string): string {
	const stop = Math.round(lightness(color) / 5) * 5;
	return shade(color, stop <= 20 ? stop + 10 : stop - 10);
}

/** The visualization palette's series fills and outlines as CSS variable declarations */
export function seriesPaletteVariables(palette: VisualizationPalette, dark: boolean): string {
	return seriesPaletteColors[palette][dark ? 'dark' : 'light']
		.slice(0, chartCount)
		.map((color, index) => `--series-${index + 1}:${color};--series-outline-${index + 1}:${seriesOutline(color)};`)
		.join('');
}
