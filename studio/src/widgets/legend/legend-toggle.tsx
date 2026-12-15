import type { Ref } from 'react';
import { iconStyles } from '../../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { Button } from '@astryxdesign/core/Button';
import { durationVars, easeVars } from '@astryxdesign/core/theme/tokens.stylex';
import { legendButton } from './legend-button.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { TextMorph } from '@/components/text-morph';

const styles = stylex.create({
	button: { outlineOffset: { default: null, ':focus-visible': -2 } },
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
	open,
	onToggle,
}: {
	ref?: Ref<HTMLButtonElement>;
	label: string;
	open: boolean;
	onToggle: () => void;
}) {
	return (
		<Button
			ref={ref}
			label={label}
			variant="ghost"
			size="sm"
			aria-expanded={open}
			onClick={onToggle}
			xstyle={[legendButton.inline, styles.button]}
		>
			<span {...stylex.props(legendButton.content)}>
				<TextMorph as="span">{label}</TextMorph>
				<Icon icon={ChevronRightIcon} size="sm" xstyle={[iconStyles.inline, styles.chevron, open && styles.open]} />
			</span>
		</Button>
	);
}
