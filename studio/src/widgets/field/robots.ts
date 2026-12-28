import { isAttachedRole } from '@doglog/dashboards/widgets/field/roles';
import type { RobotProject } from '@/three/robot-projects';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import type { WidgetBinding } from '@/widgets/widget-type';

/** The robot drawn without a model */
export const defaultRobot = widgetOptions.robot.robot.default;

/** A robot's name in menus, ex. `Swerve drivebase` */
export const robotLabel = (robot: string) =>
	widgetOptions.robot.robot.choices.find((choice) => choice.id === robot)?.label ?? robot;

export function isRobotBinding(binding: WidgetBinding): boolean {
	return binding.role?.id === 'robot' || binding.role?.id === 'ghost';
}

/** The roles to pick from. Ghost robots are robots with the Ghost setting on, so they aren't a choice of their own. */
export const roleChoices = ({ roles, ghost }: WidgetBinding) =>
	ghost === undefined ? roles : roles.filter((role) => role.id !== 'ghost');

/**
 * The robot a robot or ghost binding is drawn as in 3D: its own pick, the first robot's, the widget's `robot` option
 * (empty when it isn't set), or the swerve drivebase
 */
export function fieldRobot(binding: WidgetBinding, bindings: readonly WidgetBinding[], widgetRobot: string): string {
	return binding.robot ?? bindings.find((other) => other.role?.id === 'robot')?.robot ?? (widgetRobot || defaultRobot);
}

/** Notes for missing robot projects and parts without a robot */
export function missingRobotNotes(
	bindings: readonly WidgetBinding[],
	projects: readonly RobotProject[] | undefined,
	widgetRobot: string,
): Map<string, string> {
	const notes = new Map<string, string>();
	const onlyRobot = bindings.filter((binding) => binding.role?.id === 'robot').length === 1;
	for (const binding of bindings) {
		if (isAttachedRole(binding.role?.id) && binding.entry !== undefined && binding.sources.length === 0 && !onlyRobot) {
			notes.set(binding.id, 'Connect to a robot');
		}
		const robot = isRobotBinding(binding) ? fieldRobot(binding, bindings, widgetRobot) : defaultRobot;
		if (robot !== defaultRobot && projects?.some((project) => project.name === robot) === false) {
			notes.set(binding.id, 'Robot not added');
		}
	}
	return notes;
}
