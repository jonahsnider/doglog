// Theme choices from Settings, apart from the color code so agent command schemas can use them in Node, see `@/agent`

export const themes = ['light', 'dark', 'system'] as const;
export type Theme = (typeof themes)[number];

export const themeLabels: Record<Theme, string> = {
	light: 'Light',
	dark: 'Dark',
	system: 'System',
};

export const themePresets = ['doglog', 'match13', 'froglog', 'hoglog', 'neutral', 'frc-colors', 'custom'] as const;
export type ThemePreset = (typeof themePresets)[number];
/** The preset used until the user picks one */
export const defaultThemePreset: ThemePreset = 'doglog';

const teamThemeNames: Partial<Record<number, string>> = {
	359: '🤙',
	581: 'go dogs',
	604: 'Scrappy',
	841: 'Bio-what?',
	1678: 'Lime Time',
	4414: '🤙',
	6328: 'AdvantageStudio',
};

/** The team preset is named for the team whose colors it uses */
export const themePresetLabels: Record<ThemePreset, (teamNumber: number | null) => string> = {
	doglog: () => 'DogLog',
	match13: () => 'match13',
	froglog: () => 'FrogLog',
	hoglog: () => 'HogLog',
	neutral: () => 'Neutral',
	'frc-colors': (teamNumber) =>
		teamNumber === null ? 'Your team' : (teamThemeNames[teamNumber] ?? `Team ${teamNumber}`),
	custom: () => 'Custom',
};

export const visualizationPalettes = ['default', 'protan', 'deutan', 'tritan'] as const;
export type VisualizationPalette = (typeof visualizationPalettes)[number];

/** Number of colors in each series palette */
export const chartCount = 5;
