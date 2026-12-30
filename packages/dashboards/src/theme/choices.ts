// Theme choices from Studio${q}s Settings, which agent commands can pick, see `agent/schemas`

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
	67: '🔥',
	100: '🎩',
	246: '🦞',
	253: '🧋',
	254: 'Remember what day it is',
	359: '🤙',
	316: '🛸',
	498: '🐍💙',
	581: 'go dogs',
	604: 'Scrappy',
	694: 'DogLog Stuydio',
	841: 'Bio-what?',
	1108: '🐈‍⬛',
	1323: '🐺',
	1671: '🐦‍🔥🪿🐦',
	1678: 'Lime Time',
	5924: '🌉',
	1706: '🤘',
	1710: '🐦‍⬛',
	1796: '🐯',
	1868: '🚀🍪',
	2046: '🐻',
	2056: '🍁',
	2481: '🏴‍☠️',
	2910: '🃏',
	3847: '-△◅',
	4414: '🤙',
	4613: '🕷️',
	5199: '🐬🚀',
	5817: '🦄🦖',
	5940: '🍞',
	6238: '🍿🐧',
	6328: 'AdvantageStudio',
	6665: '🦦',
	6962: '✨',
	6995: '🦂',
	8044: '🐝',
	8214: '🦄',
	6329: '🦌',
	7667: '🦦',
	8793: '🎃',
	9072: '🐯',
	9408: '🐻💙',
	5907: '☘️',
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
export const chartCount = 9;
