import type { Ref } from 'react';
import { iconStyles } from '../../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { Button } from '@astryxdesign/core/Button';
import { durationVars, easeVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { legendButton } from './legend-button.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { TextMorph } from '@/components/text-morph';

const styles = stylex.create({
	button: { outlineOffset: { default: null, ':focus-visible': -2 } },
	legend: { marginInlineStart: 0, paddingInline: 0, minWidth: 20 },
	content: { display: 'flex', alignItems: 'center' },
	icon: { display: 'grid', placeItems: 'center', width: 20 },
	count: {
		whiteSpace: 'nowrap',
		paddingInlineEnd: spacingVars['--spacing-1'],
		transitionProperty: 'opacity',
		transitionDelay: `calc(${durationVars['--duration-fast-min']} * var(--motion-scale) / 2)`,
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	hidden: { position: 'absolute', insetInlineStart: 20, opacity: 0, transitionDelay: '0ms', pointerEvents: 'none' },
	chevron: {
		// Keep the chevron on its own layer so WebKit doesn't blank the button during its press animation.
		willChange: 'transform',
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: { transform: 'rotate(90deg)' },
});

export function LegendToggle({
	ref,
	label,
	showCount,
	open,
	onToggle,
}: {
	ref?: Ref<HTMLButtonElement>;
	label: string;
	showCount?: boolean;
	open: boolean;
	onToggle: () => void;
}) {
	const chevron = (
		<Icon icon={ChevronRightIcon} size="sm" xstyle={[iconStyles.inline, styles.chevron, open && styles.open]} />
	);
	const text = <TextMorph as="span">{label}</TextMorph>;
	return (
		<Button
			ref={ref}
			label={showCount === false ? 'Collapse legend' : label}
			variant="ghost"
			size="sm"
			aria-expanded={open}
			onClick={onToggle}
			xstyle={[legendButton.inline, styles.button, showCount !== undefined && styles.legend]}
		>
			{showCount === undefined ? (
				<span {...stylex.props(legendButton.content)}>
					{text}
					{chevron}
				</span>
			) : (
				<span {...stylex.props(styles.content)}>
					<span {...stylex.props(styles.icon)}>{chevron}</span>
					<span {...stylex.props(styles.count, !showCount && styles.hidden)}>{text}</span>
				</span>
			)}
		</Button>
	);
}
