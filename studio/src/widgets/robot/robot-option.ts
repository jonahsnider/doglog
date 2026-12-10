import { getLastRobot, rememberRobot } from '@/three/robot-projects';
import { RobotChoices, RobotCommands } from '@/widgets/robot/robot-option-menu';
import type { WidgetOption } from '@/widgets/widget-type';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

/** The robot drawn without a model */
export const defaultRobot = widgetOptions.robot.robot.default;

/** What Studio adds to the robot option, the swerve drivebase or the robot of a project the user added */
export const robotOptionParts = {
	initial: getLastRobot,
	menu: { Choices: RobotChoices, Commands: RobotCommands, onPick: rememberRobot },
} satisfies Partial<WidgetOption>;
