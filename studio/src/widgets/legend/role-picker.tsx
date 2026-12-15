import { iconStyles } from '../../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import { LegendMenu } from '@/widgets/legend/legend-menu';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	label: {
		display: 'grid',
		gridTemplateColumns: 'minmax(0, 1fr)',
		maxWidth: '50%',
		flexShrink: 0,
		color: colorVars['--color-text-secondary'],
	},
	// Each role's width, never shown
	sizer: {
		visibility: 'hidden',
		whiteSpace: 'nowrap',
		overflow: 'hidden',
		gridArea: '1 / 1',
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-0-5'],
	},
	text: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
	current: { maxWidth: '100%', gridArea: '1 / 1', display: 'grid', justifySelf: 'end' },
});

const chevron = <Icon icon={ChevronDownIcon} size="sm" xstyle={iconStyles.inline} />;

/** Reserve the widest role's width so changing roles doesn't move the field. */
export function RoleLabel({ binding, onPick }: { binding: WidgetBinding; onPick: (role: string) => void }) {
	return (
		<span {...stylex.props(styles.label)}>
			{binding.roles.length > 1 &&
				binding.roles.map((role) => (
					<span key={role.id} aria-hidden {...stylex.props(styles.sizer)}>
						{role.label}
						{chevron}
					</span>
				))}
			<span {...stylex.props(styles.current)}>
				{binding.roles.length > 1 ? (
					<RolePicker binding={binding} onPick={onPick} />
				) : (
					<span {...stylex.props(styles.text)}>{binding.roleLabel}</span>
				)}
			</span>
		</span>
	);
}

function RolePicker({ binding, onPick }: { binding: WidgetBinding; onPick: (role: string) => void }) {
	return (
		<LegendMenu
			label={`Draw ${binding.name} as`}
			trigger={
				<>
					<span {...stylex.props(styles.text)}>{binding.roleLabel}</span>
					{chevron}
				</>
			}
		>
			<DropdownMenuRadioGroup label="Draw as" value={binding.role?.id} onChange={onPick}>
				{binding.roles.map((role) => (
					<DropdownMenuRadioItem key={role.id} value={role.id} label={role.label} />
				))}
			</DropdownMenuRadioGroup>
		</LegendMenu>
	);
}
