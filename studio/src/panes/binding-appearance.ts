import { updateLayout } from '@/dashboards/panes';
import { rememberRobot } from '@/three/robot-projects';
import { isRobotBinding } from '@/widgets/field/robots';
import type { WidgetBinding } from '@/widgets/widget-type';
import { setBindingGhost, setBindingPick, setBindingRole } from '@doglog/dashboards/widgets/bindings';

/** The changes the legend's and context menu's "Show as" menus make to a pane's bindings */
export function bindingAppearance(dashboardId: string, paneId: string, bindings: readonly WidgetBinding[]) {
	const find = (id: string) => bindings.find((binding) => binding.id === id);
	return {
		/** Ghosts stay ghosts in their new role */
		setRole: (bindingId: string, role: string) =>
			updateLayout(dashboardId, (layout) => {
				const next = setBindingRole(layout, paneId, bindingId, role);
				return find(bindingId)?.ghost === true ? setBindingGhost(next, paneId, bindingId, role, true) : next;
			}),
		setGhost: (bindingId: string, ghost: boolean) =>
			updateLayout(dashboardId, (layout) =>
				setBindingGhost(layout, paneId, bindingId, find(bindingId)?.role?.id, ghost),
			),
		/** Shows the binding as a robot too if it isn't one. `undefined` lets the widget pick the robot again. */
		setRobot: (bindingId: string, robot: string | undefined) => {
			if (robot !== undefined) {
				rememberRobot(robot);
			}
			const binding = find(bindingId);
			updateLayout(dashboardId, (layout) => {
				const next = setBindingPick(layout, paneId, bindingId, 'robot', robot);
				return robot === undefined || binding === undefined || isRobotBinding(binding)
					? next
					: setBindingGhost(next, paneId, bindingId, 'robot', binding.ghost === true);
			});
		},
	};
}
