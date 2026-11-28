// Bindings a widget lists from its robot's config, ex. a part's `entry`, which aren't saved until the user changes them,
// so parts added to the robot later are listed too. See `widgetBindings()`.
import { useSelector } from '@tanstack/react-store';
import type { Widget } from '@/panes/layout';
import { type PartEntry, type RobotParts, robotPartsStore } from '@/three/robot-parts';
import type { Binding } from '@/widgets/bindings';
import { pickedOption } from '@/widgets/options';
import { widgetOptions } from '@/widgets/widget-info';
import type { RoleOption } from '@/widgets/widget-type';

/** The role that moves a part, also the ID of the binding listed for the part's entry */
const partRoleId = (part: string) => `part:${part}`;

/** The name of the part a role or binding ID is for, see `partRoleId()` */
export function partOf(id: string | undefined): string | undefined {
	return id?.startsWith('part:') === true ? id.slice('part:'.length) : undefined;
}

/** The role of a `Pose3d` entry that isn't any part's */
const noPart: RoleOption = { id: 'none', label: 'No part' };

/** The parts of every robot, for components to list a widget's parts again when they change */
export const useRobotParts = (): RobotParts => useSelector(robotPartsStore);

/** The parts of the robot a widget draws, empty for the swerve drivebase or a robot that isn't added on this device */
export function widgetParts(
	widget: Widget | undefined,
	robotParts: RobotParts = robotPartsStore.get(),
): readonly PartEntry[] {
	if (widget?.type !== 'robot') {
		return [];
	}
	const robot = pickedOption(widget, widgetOptions.robot.robot);
	return robot === undefined ? [] : (robotParts[robot] ?? []);
}

/** Roles for a `Pose3d` entry, the part whose entry it is first, or "No part" first when it isn't one */
export function partRoles(entryName: string, parts: readonly PartEntry[]): RoleOption[] {
	const roles = parts.map(({ name }) => ({ id: partRoleId(name), label: `${name} part` }));
	const own = parts.findIndex(({ entry }) => entry === entryName);
	return own === -1 ? [noPart, ...roles] : [roles[own]!, ...roles.toSpliced(own, 1), noPart];
}

/** The bindings a widget lists from its robot's config before the user changes them */
export function configBindings(widget: Widget | undefined, robotParts?: RobotParts): Binding[] {
	return widgetParts(widget, robotParts).flatMap(({ name, entry }) =>
		entry === undefined ? [] : [{ id: partRoleId(name), name: entry, role: partRoleId(name) }],
	);
}
