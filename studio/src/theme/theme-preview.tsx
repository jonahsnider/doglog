import { radiusVars, shadowVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import type { Theme } from '@doglog/dashboards/theme/choices';
import { useMobileLayout } from '@/lib/mobile-layout';
import type { ThemePreviewColors } from '@/theme/theme-color';

const styles = stylex.create({
	preview: {
		display: 'block',
		position: 'relative',
		aspectRatio: '16 / 10',
	},
	phonePreview: {
		aspectRatio: '9 / 16',
		width: 'min(100%, 6rem)',
		alignSelf: 'center',
	},
	previewFrame: {
		position: 'absolute',
		inset: 0,
		display: 'flex',
		overflow: 'hidden',
		borderWidth: 1,
		borderStyle: 'solid',
		borderRadius: radiusVars['--radius-inner'],
	},
	phoneFrame: {
		flexDirection: 'column',
	},
	phoneHeader: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		padding: spacingVars['--spacing-1-5'],
		borderBlockEndWidth: 1,
		borderBlockEndStyle: 'solid',
	},
	phoneTitle: {
		width: '50%',
		marginInlineEnd: 'auto',
	},
	phoneAction: {
		width: spacingVars['--spacing-1-5'],
	},
	previewDarkHalf: {
		clipPath: 'inset(0 0 0 50%)',
	},
	previewContent: {
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
		gap: spacingVars['--spacing-1-5'],
		padding: spacingVars['--spacing-2'],
	},
	previewBar: {
		height: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-full'],
	},
	previewButton: {
		width: '33%',
		height: spacingVars['--spacing-2'],
		marginBlockStart: 'auto',
		marginInlineStart: 'auto',
		borderRadius: radiusVars['--radius-full'],
	},
	swatch: {
		display: 'block',
		width: spacingVars['--spacing-8'],
		aspectRatio: '1',
		borderWidth: 1,
		borderStyle: 'solid',
		borderRadius: radiusVars['--radius-full'],
		boxShadow: shadowVars['--shadow-low'],
		// The border is translucent, so the gradient has to reach under it instead of repeating there
		backgroundOrigin: 'border-box',
	},
	fill: (color: string) => ({ backgroundColor: color }),
	edge: (color: string) => ({ borderColor: color }),
	// The muted accent is close to the surface, so blend in the primary to keep the transition even.
	gradient: (surface: string, accent: string, primary: string) => ({
		backgroundImage: `linear-gradient(135deg in oklab, ${surface} 8%, color-mix(in oklab, ${accent} 65%, ${primary}) 50%, ${primary} 92%)`,
	}),
	width: (width: string) => ({ width }),
});

/** Previews Studio in a theme, with system showing the light and dark themes side by side */
export function ThemeModePreview({
	theme,
	light,
	dark,
}: {
	theme: Theme;
	light: ThemePreviewColors;
	dark: ThemePreviewColors;
}) {
	const mobile = useMobileLayout();
	return (
		<span {...stylex.props(styles.preview, mobile && styles.phonePreview)}>
			<ThemePreview mobile={mobile} colors={theme === 'dark' ? dark : light} />
			{theme === 'system' && <ThemePreview mobile={mobile} colors={dark} darkHalf />}
		</span>
	);
}

function ThemePreview({
	colors,
	mobile,
	darkHalf = false,
}: {
	colors: ThemePreviewColors;
	mobile: boolean;
	darkHalf?: boolean;
}) {
	return (
		<span
			aria-hidden="true"
			{...stylex.props(
				styles.previewFrame,
				mobile && styles.phoneFrame,
				styles.fill(colors.surface),
				styles.edge(colors.border),
				darkHalf && styles.previewDarkHalf,
			)}
		>
			{mobile ? <PhonePreview colors={colors} /> : <DesktopPreview colors={colors} />}
		</span>
	);
}

function DesktopPreview({ colors }: { colors: ThemePreviewColors }) {
	return (
		<svg width="100%" height="100%" viewBox="0 0 160 100" preserveAspectRatio="none">
			<rect width="160" height="100" fill={colors.sidebar} />
			<rect x="6" y="8" width="7" height="7" rx="2" fill={colors.primary} />
			<rect x="16" y="9" width="20" height="5" rx="2.5" fill={colors.accent} />
			<rect x="5" y="24" width="32" height="10" rx="4" fill={colors.accent} />
			<rect x="7" y="40" width="26" height="5" rx="2.5" fill={colors.border} />
			<rect x="7" y="51" width="20" height="5" rx="2.5" fill={colors.border} />

			<g fill={colors.surface} stroke={colors.border}>
				<rect x="42" y="5" width="113" height="55" rx="5" />
				<rect x="42" y="65" width="113" height="30" rx="5" />
			</g>
			<rect x="49" y="12" width="33" height="5" rx="2.5" fill={colors.bar} />
			<path
				d="M49 47 L62 44 L70 32 L81 39 L94 37 L104 23 L116 31 L127 28 L136 36 L148 25"
				fill="none"
				stroke={colors.primary}
				strokeWidth="2.5"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
			<rect x="49" y="72" width="44" height="5" rx="2.5" fill={colors.bar} />
			<rect x="49" y="83" width="30" height="5" rx="2.5" fill={colors.bar} />
			<rect x="118" y="76" width="30" height="8" rx="4" fill={colors.accent} />
		</svg>
	);
}

function PhonePreview({ colors }: { colors: ThemePreviewColors }) {
	const action = <span {...stylex.props(styles.previewBar, styles.phoneAction, styles.fill(colors.primary))} />;
	return (
		<>
			<span {...stylex.props(styles.phoneHeader, styles.fill(colors.sidebar), styles.edge(colors.border))}>
				{action}
				<span {...stylex.props(styles.previewBar, styles.phoneTitle, styles.fill(colors.accent))} />
				{action}
				{action}
			</span>
			<span {...stylex.props(styles.previewContent)}>
				<span {...stylex.props(styles.previewBar, styles.fill(colors.bar), styles.width('75%'))} />
				<span {...stylex.props(styles.previewBar, styles.fill(colors.bar), styles.width('50%'))} />
				<span {...stylex.props(styles.previewButton, styles.fill(colors.primary))} />
			</span>
		</>
	);
}

export function ThemeSwatch({ colors }: { colors: ThemePreviewColors }) {
	return (
		<span
			aria-hidden="true"
			{...stylex.props(
				styles.swatch,
				styles.edge(colors.border),
				styles.gradient(colors.surface, colors.accent, colors.primary),
			)}
		/>
	);
}
