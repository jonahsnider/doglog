import { colorVars, radiusVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';

export const legendButton = stylex.create({
	inline: {
		minWidth: 0,
		// The negative margins put the padding outside the label, so the button can be wider than its grid cell.
		maxWidth: 'none',
		flexShrink: 0,
		fontWeight: 'inherit',
		marginInline: `calc(-1 * ${spacingVars['--spacing-1']})`,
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
