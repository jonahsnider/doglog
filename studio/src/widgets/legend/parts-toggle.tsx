import {
	colorVars,
	durationVars,
	easeVars,
	focusVars,
	radiusVars,
	spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { TextMorph } from '@/components/text-morph';

const styles = stylex.create({
	// Text with a hover background like the legend's pickers, see `LegendMenu`
	toggle: {
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-0-5'],
		marginInline: `calc(-1 * ${spacingVars['--spacing-1']})`,
		paddingInline: spacingVars['--spacing-1'],
		borderRadius: radiusVars['--radius-inner'],
		color: { default: colorVars['--color-text-secondary'], ':hover': colorVars['--color-text-primary'] },
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
		cursor: 'pointer',
		outlineStyle: { default: 'none', ':focus-visible': focusVars['--focus-outline-style'] },
		outlineWidth: focusVars['--focus-outline-width'],
		outlineColor: focusVars['--focus-outline-color'],
	},
	chevron: {
		width: 12,
		height: 12,
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: { transform: 'rotate(90deg)' },
});

/** Shows or hides the part bindings listed under a robot's legend row, ex. "6 parts" */
export function PartsToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
	return (
		<button type="button" aria-expanded={open} onClick={onToggle} {...stylex.props(styles.toggle)}>
			<TextMorph as="span">{count === 1 ? '1 part' : `${count} parts`}</TextMorph>
			<ChevronRightIcon {...stylex.props(styles.chevron, open && styles.open)} />
		</button>
	);
}
