import { Icon } from '@astryxdesign/core/Icon';
import { colorVars, spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { ghostLabel } from '@doglog/dashboards/widgets/bindings';
import * as stylex from '@stylexjs/stylex';
import { use } from 'react';
import { WidgetBindingsContext } from '@/entries/drag';
import { isRobotBinding, robotLabel, roleChoices } from '@/widgets/field/robots';
import { LegendMenu } from '@/widgets/legend/legend-menu';
import { ShowAsChoices } from '@/widgets/legend/show-as-choices';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	label: {
		display: 'grid',
		gridTemplateColumns: 'minmax(0, 1fr)',
		maxWidth: '50%',
		flexShrink: 0,
		color: colorVars['--color-text-secondary'],
	},
	// Shrinks once the row's name is as short as it gets, see `LegendMenu`
	robot: { maxWidth: 'none', minWidth: 0, flexShrink: 0.001 },
	// Each role's width, never shown
	sizer: {
		paddingInlineEnd: spacingVars['--spacing-1'],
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

/**
 * Shows a binding's role and picks it. With `robot`, robots show the one they're drawn as instead, ex.
 * `581 Comp Bot (ghost)`.
 */
export function RolePicker({ binding, robot }: { binding: WidgetBinding; robot: string | undefined }) {
	const widget = use(WidgetBindingsContext);
	const { ghost, role, roles } = binding;
	const showsRobot = robot !== undefined && isRobotBinding(binding);
	const label = showsRobot
		? `${robotLabel(robot)}${ghost === true ? ' (ghost)' : ''}`
		: (binding.roleLabel ?? role?.label);
	// Just a label where bindings can't change, ex. on a locked dashboard
	const canPick = widget?.locked !== true && (roles.length > 1 || ghost !== undefined);
	return (
		<span {...stylex.props(styles.label, showsRobot && styles.robot)}>
			{/* Reserve the widest role's width so changing roles doesn't move the field */}
			{canPick &&
				!showsRobot &&
				roleChoices(binding).map((option) => (
					<span key={option.id} aria-hidden {...stylex.props(styles.sizer)}>
						{ghostLabel(option, ghost)}
						<Icon icon="chevronDown" size="sm" />
					</span>
				))}
			<span {...stylex.props(styles.current)}>
				{canPick && widget ? (
					<LegendMenu label={`Show ${binding.name} as`} trigger={label} isShrinkable={showsRobot}>
						<ShowAsChoices binding={binding} robot={robot} edits={widget} />
					</LegendMenu>
				) : (
					<span {...stylex.props(styles.text)}>{label}</span>
				)}
			</span>
		</span>
	);
}
