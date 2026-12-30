import { defineTheme } from '@astryxdesign/core/theme';
import { team581Theme } from '@team581/astryx-theme/themes/team581';
import { liftVariable, liftedParts, themeColorTokenNames, themeColorVariable } from '@/theme/theme-color';

/**
 * Team 581's theme with colors generated for the theme color setting, applied as CSS variables that already switch with
 * the color mode, see `applyThemeColor()` in `@/theme/theme-color`. Presets, contrast levels, and custom colors restyle
 * every component without redefining the theme.
 */
export const studioTheme = defineTheme({
	name: 'doglog-studio',
	extends: team581Theme,
	tokens: {
		...Object.fromEntries(themeColorTokenNames.map((token) => [token, `var(${themeColorVariable(token)})`])),
		...(import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1' && {
			'--font-family-body': 'system-ui, sans-serif',
			'--font-family-heading': 'system-ui, sans-serif',
			'--font-family-code': 'ui-monospace, monospace',
			'--color-background-body': 'var(--native-surface, Canvas)',
			'--color-background-surface': 'var(--native-surface, Canvas)',
			'--color-background-card': `var(--native-card, var(${themeColorVariable('--color-background-card')}))`,
			'--color-background-popover': `var(--native-popover, var(${themeColorVariable('--color-background-popover')}))`,
			'--color-text-primary': 'CanvasText',
			'--color-icon-primary': 'CanvasText',
		}),
		// Studio is a dense desktop app, so small controls match its 24px toolbar buttons
		'--size-element-sm': '24px',
	},
	components: {
		...Object.fromEntries(
			Object.entries(liftedParts).map(([part, styles]) => [
				part,
				Object.fromEntries(
					styles.map((style) => {
						// Per mode, to replace the Team 581 palette's lifts rather than lose to them
						const lift = { '--color-text-secondary': `var(${liftVariable(part, style)})` };
						return [style, { '@light': lift, '@dark': lift }];
					}),
				),
			]),
		),
		'empty-state-description': { base: { textWrap: 'balance' } },
	},
});
