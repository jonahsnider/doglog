import {
	DropdownMenuCheckboxItem,
	DropdownMenuDivider,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSubMenu,
	useDropdownMenuContext,
} from '@astryxdesign/core/DropdownMenu';
import { RadioIndicator } from '@astryxdesign/core/Indicator';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import * as stylex from '@stylexjs/stylex';
import { useMediaQuery } from '@/hooks/use-media-query';
import type { WidgetBindings } from '@/entries/drag';
import { isRobotBinding, robotLabel, roleChoices } from '@/widgets/field/robots';
import { RobotChoices, RobotCommands } from '@/widgets/robot/robot-option-menu';
import type { WidgetBinding } from '@/widgets/widget-type';

const { choices } = widgetOptions.robot.robot;

const styles = stylex.create({
	touchLabel: { display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
});

/**
 * Picks a binding's role, and on the field whether it's a ghost. With `robot`, the robot it's drawn as when it's one,
 * its Robot role opens the robot widget's Robot choices and commands.
 */
export function ShowAsChoices({
	binding,
	robot,
	label = 'Show as',
	edits,
}: {
	binding: WidgetBinding;
	robot: string | undefined;
	label?: string;
	edits: Pick<WidgetBindings, 'setRole' | 'setGhost' | 'setRobot'>;
}) {
	const { id, ghost, role } = binding;
	const menu = useDropdownMenuContext();
	const touch = useMediaQuery('(pointer: coarse)');
	const isRobot = isRobotBinding(binding);
	const pickRobot = (next: string | undefined) => edits.setRobot(id, next);
	const robotMark = (
		<RadioIndicator size={menu?.menuSize === 'sm' ? 'sm' : 'md'} state={isRobot ? 'checked' : 'unchecked'} />
	);
	return (
		<>
			<DropdownMenuRadioGroup
				label={label}
				value={ghost !== undefined && isRobot ? 'robot' : role?.id}
				onChange={(next) => edits.setRole(id, next)}
			>
				{roleChoices(binding).map((option) =>
					option.id === 'robot' && robot !== undefined ? (
						<DropdownMenuSubMenu
							key={option.id}
							// Radio items' marks are at the end of the row on touch screens
							label={
								touch ? (
									<span {...stylex.props(styles.touchLabel)}>
										{option.label}
										{robotMark}
									</span>
								) : (
									option.label
								)
							}
							description={robotLabel(robot)}
							icon={touch ? undefined : robotMark}
							aria-current={isRobot || undefined}
						>
							<DropdownMenuRadioGroup label={option.label} value={isRobot ? robot : undefined} onChange={pickRobot}>
								{choices.map((choice) => (
									<DropdownMenuRadioItem key={choice.id} value={choice.id} label={choice.label} />
								))}
								<RobotChoices />
							</DropdownMenuRadioGroup>
							<DropdownMenuDivider />
							{/* Only the robot it's drawn as can be edited or removed */}
							<RobotCommands value={isRobot ? robot : ''} pick={pickRobot} />
						</DropdownMenuSubMenu>
					) : (
						<DropdownMenuRadioItem key={option.id} value={option.id} label={option.label} />
					),
				)}
			</DropdownMenuRadioGroup>
			{ghost !== undefined && (
				<>
					<DropdownMenuDivider />
					<DropdownMenuCheckboxItem label="Ghost" value={ghost} onChange={(next) => edits.setGhost(id, next)} />
				</>
			)}
		</>
	);
}
