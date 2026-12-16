import {
	DropdownMenuDivider,
	DropdownMenuGroup,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
} from '@astryxdesign/core/DropdownMenu';
import { use } from 'react';
import { WidgetBindingsContext } from '@/entries/drag';
import { LegendMenu } from '@/widgets/legend/legend-menu';
import { RobotChoices, RobotCommands } from '@/widgets/robot/robot-option-menu';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import type { WidgetBinding } from '@/widgets/widget-type';

const { choices } = widgetOptions.robot.robot;

/**
 * Picks the binding's role and the robot it's drawn as in one menu, ex. `581 Comp Bot (ghost)`, with the robot
 * widget's Robot option's choices and commands
 */
export function RobotPicker({ binding, robot }: { binding: WidgetBinding; robot: string }) {
	const name = choices.find((choice) => choice.id === robot)?.label ?? robot;
	const widget = use(WidgetBindingsContext);
	const pick = (next: string | undefined) => widget?.setRobot(binding.id, next);
	return (
		<LegendMenu
			label={`Show ${binding.name} as`}
			isShrinkable
			trigger={binding.role?.id === 'ghost' ? `${name} (ghost)` : name}
		>
			<DropdownMenuGroup title="Show as">
				<DropdownMenuRadioGroup
					label="Show as"
					value={binding.role?.id}
					onChange={(role) => widget?.setRole(binding.id, role)}
				>
					{binding.roles.map((role) => (
						<DropdownMenuRadioItem key={role.id} value={role.id} label={role.label} />
					))}
				</DropdownMenuRadioGroup>
			</DropdownMenuGroup>
			<DropdownMenuDivider />
			<DropdownMenuGroup title="Robot">
				<DropdownMenuRadioGroup label="Robot" value={robot} onChange={pick}>
					{choices.map((choice) => (
						<DropdownMenuRadioItem key={choice.id} value={choice.id} label={choice.label} />
					))}
					<RobotChoices />
				</DropdownMenuRadioGroup>
			</DropdownMenuGroup>
			<DropdownMenuDivider />
			<RobotCommands value={robot} pick={pick} />
		</LegendMenu>
	);
}
