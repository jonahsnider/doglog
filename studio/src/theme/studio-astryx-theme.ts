import { defineTheme } from '@astryxdesign/core/theme';
import { team581Theme } from '@team581/astryx-theme/themes/team581';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import { createElement } from 'react';
import { liftVariable, liftedParts, themeColorTokenNames, themeColorVariable } from '@/theme/theme-color';

/**
 * Team 581's theme with colors generated for the theme color setting, applied as CSS variables that already switch with
 * the color mode, see `applyThemeColor()` in `@/theme/theme-color`. Presets, contrast levels, and custom colors restyle
 * every component without redefining the theme.
 */
export const studioTheme = defineTheme({
	name: 'doglog-studio',
	extends: team581Theme,
	// The one icon the Team 581 theme leaves to Astryx's own drawing, so the iOS app draws it as an SF Symbol too
	...(STUDIO_IOS && {
		icons: { 'numberInput:stepperDown': createElement(ChevronDownIcon, { size: '1em', 'aria-hidden': true }) },
	}),
	tokens: {
		...Object.fromEntries(themeColorTokenNames.map((token) => [token, `var(${themeColorVariable(token)})`])),
		// Match the surrounding native view using WebKit's system colors in the active color scheme.
		...(import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1' && {
			'--color-background-body': 'Canvas',
			'--color-background-surface': 'Canvas',
			'--color-text-primary': 'CanvasText',
			'--color-icon-primary': 'CanvasText',
		}),
		// Studio is a dense desktop app, so small controls match its 24px toolbar buttons
		'--size-element-sm': '24px',
		// The iOS app uses the system's fonts, SF Pro and SF Mono, like other iOS apps
		...(STUDIO_IOS && {
			'--font-family-body': 'system-ui, sans-serif',
			'--font-family-heading': 'system-ui, sans-serif',
			'--font-family-code': 'ui-monospace, monospace',
		}),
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
