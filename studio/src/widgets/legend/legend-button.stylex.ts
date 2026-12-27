import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export const legendButton = stylex.create({
	inline: {
		minWidth: 0,
		maxWidth: 'none',
		flexShrink: 0,
		fontWeight: 'inherit',
		// Offset only the leading padding so adjacent buttons don't both extend into the gap.
		marginInlineStart: `calc(-1 * ${spacingVars['--spacing-1']})`,
		paddingInline: spacingVars['--spacing-1'],
		paddingBlock: 0,
		borderRadius: radiusVars['--radius-inner'],
		color: {
			default: colorVars['--color-text-secondary'],
			':is(:hover, [aria-expanded=true])': colorVars['--color-text-primary'],
		},
	},
	content: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-0-5'],
	},
});
