import type { Frame } from '../../../packages/extension-sdk/src/protocol';
import { tokenDefaults } from '@astryxdesign/core/theme';
import { chartCount } from '@doglog/dashboards/theme/choices';

/** The theme's variables that extensions get: every Astryx token, and the colors widgets give their entries */
const themeTokens: readonly string[] = [
	...Object.keys(tokenDefaults),
	...Array.from({ length: chartCount }, (_, index) => `--series-${index + 1}`),
];

export function appearance(element: HTMLElement): Frame['appearance'] {
	const style = getComputedStyle(element);
	// Every token of Studio's theme, resolved, so an extension's own components can match it
	const colors: Record<string, string> = {};
	for (const name of themeTokens) {
		const value = style.getPropertyValue(name).trim();
		if (value !== '') {
			colors[name] = value;
		}
	}
	return { theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light', colors };
}
