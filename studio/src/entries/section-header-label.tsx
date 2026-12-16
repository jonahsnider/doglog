import type { UseCollapsibleReturn } from '@astryxdesign/core/Collapsible';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { iconStyles } from '../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import {
	colorVars,
	durationVars,
	easeVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import EyeOffIcon from 'lucide-react/icons/eye-off';
import ListChecksIcon from 'lucide-react/icons/list-checks';
import PinIcon from 'lucide-react/icons/pin';
import SigmaIcon from 'lucide-react/icons/sigma';
import { TextMorph } from '@/components/text-morph';

const styles = stylex.create({
	toggle: {
		display: 'flex',
		flexShrink: 0,
		minWidth: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		height: 28,
		paddingInline: spacingVars['--spacing-1'],
		borderRadius: radiusVars['--radius-element'],
		outline: 'none',
		cursor: 'pointer',
		// Like other sidebar section headers, only keyboard focus fills it
		backgroundColor: {
			default: null,
			':focus-visible': colorVars['--color-overlay-hover'],
		},
	},
	chevron: {
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: {
		transform: 'rotate(90deg)',
	},
	computed: { flex: 1 },
	hidden: { marginInline: spacingVars['--spacing-1'] },
	label: {
		flex: 1,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		textAlign: 'start',
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		fontWeight: fontWeightVars['--font-weight-semibold'],
	},
	count: {
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
		fontVariantNumeric: 'tabular-nums',
	},
});

const sectionHeaders = {
	active: { icon: ListChecksIcon, label: 'Active' },
	pinned: { icon: PinIcon, label: 'Pinned' },
	computed: { icon: SigmaIcon, label: 'Computed' },
	hidden: { icon: EyeOffIcon, label: 'Hidden' },
};

export function SectionHeaderLabel({ section, count }: { section: keyof typeof sectionHeaders; count: number }) {
	const { icon, label } = sectionHeaders[section];
	return (
		<>
			<Icon icon={icon} size="sm" color="secondary" xstyle={iconStyles.inline} />
			<span {...stylex.props(styles.label)}>{label}</span>
			<TextMorph {...stylex.props(styles.count)}>{count}</TextMorph>
		</>
	);
}

export function SectionTrigger({
	section,
	count,
	triggerProps,
}: {
	section: 'computed' | 'hidden';
	count: number;
	triggerProps: UseCollapsibleReturn['triggerProps'];
}) {
	return (
		<button type="button" {...triggerProps} {...stylex.props(styles.toggle, styles[section])}>
			<Icon
				icon={ChevronRightIcon}
				size="sm"
				color="secondary"
				xstyle={[styles.chevron, triggerProps['aria-expanded'] === true && styles.open]}
			/>
			<SectionHeaderLabel section={section} count={count} />
		</button>
	);
}
