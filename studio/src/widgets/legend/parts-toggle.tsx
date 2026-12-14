import { iconStyles } from '../../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { Button } from '@astryxdesign/core/Button';
import { durationVars, easeVars } from '@astryxdesign/core/theme/tokens.stylex';
import { legendButton } from './legend-button.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { TextMorph } from '@/components/text-morph';

const styles = stylex.create({
	chevron: {
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	open: { transform: 'rotate(90deg)' },
});

/** Shows or hides the part bindings listed under a robot's legend row, ex. "6 parts" */
export function PartsToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
	const label = count === 1 ? '1 part' : `${count} parts`;
	return (
		<Button
			label={label}
			variant="ghost"
			size="sm"
			aria-expanded={open}
			onClick={onToggle}
			xstyle={legendButton.inline}
		>
			<span {...stylex.props(legendButton.content)}>
				<TextMorph as="span">{label}</TextMorph>
				<Icon icon={ChevronRightIcon} size="sm" xstyle={[iconStyles.inline, styles.chevron, open && styles.open]} />
			</span>
		</Button>
	);
}
