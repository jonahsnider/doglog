// Bindings a widget lists from its robots' configs, ex. a part's `entry`, which aren't saved until the user changes them,
// so parts added to the robot later are listed too. See `widgetBindings()`.
import { useSelector } from '@tanstack/react-store';
import type { Entry } from '@/data/data-store';
import type { Widget } from '@/panes/layout';
import { isAngleAxis } from '@/three/project-schema';
import { type PartEntry, type RobotParts, robotPartsStore } from '@/three/robot-parts';
import type { Binding } from '@/widgets/bindings';
import { pickedOption } from '@/widgets/options';
import { widgetOptions } from '@/widgets/widget-info';
import type { RoleOption, WidgetBinding } from '@/widgets/widget-type';

/** The role that moves a part */
const partRoleId = (part: string) => `part:${part}`;

/** The name of the part a role is for, or a robot widget's binding listed for it, see `partRoleId()` */
export function partOf(id: string | undefined): string | undefined {
	return id?.startsWith('part:') === true ? id.slice('part:'.length) : undefined;
}

/**
 * The ID of the binding listed for a part's entry: its role's ID in a robot widget, and on the field, after the ID of
 * the robot binding it's listed for
 */
const listedId = (part: string, owner?: string) =>
	owner === undefined ? partRoleId(part) : `${owner}:${partRoleId(part)}`;

/** Whether a binding is one listed from a robot's config, see `configBindings()` */
export const isListedBinding = (id: string) => /^(?:[^:]+:)?part:/u.test(id);

/** The robot binding a field binding listed from a robot's config is for, see `listedId()` */
export function listedOwner(id: string): string | undefined {
	return /^([^:]+):part:/u.exec(id)?.[1];
}

/** The role of a `Pose3d` entry in a robot widget that isn't any part's */
const noPart: RoleOption = { id: 'none', label: 'No part' };

/** The parts of every robot, for components to list a widget's parts again when they change */
export const useRobotParts = (): RobotParts => useSelector(robotPartsStore);

/**
 * The robot each of a field widget's robot bindings is drawn as, by binding ID: its own pick, the first robot's, or the
 * widget's. Like `fieldRobot()`, but from the saved bindings, since which ones are robots isn't known without entries.
 */
function fieldRobots(widget: Widget, saved: readonly Binding[]): Map<string, string | undefined> {
	// Bindings whose role isn't picked might be robots, the ones that aren't are dropped, see `withoutStrayParts()`
	const robots = saved.filter(({ id, role }) => !isListedBinding(id) && (role === undefined || role === 'robot'));
	const first = robots[0]?.robot ?? pickedOption(widget, widgetOptions.field.robot);
	return new Map(robots.map(({ id, robot }) => [id, robot ?? first]));
}

/** The parts of the robots a widget draws, empty for the swerve drivebase or robots that aren't added on this device */
export function widgetParts(
	widget: Widget | undefined,
	saved: readonly Binding[],
	robotParts: RobotParts = robotPartsStore.get(),
): readonly PartEntry[] {
	if (widget?.type === 'robot') {
		const robot = pickedOption(widget, widgetOptions.robot.robot);
		return robot === undefined ? [] : (robotParts[robot] ?? []);
	}
	if (widget?.type !== 'field') {
		return [];
	}
	// Parts of the same name are moved by the same role
	const parts = new Map<string, PartEntry>();
	for (const robot of new Set(fieldRobots(widget, saved).values())) {
		for (const part of robot === undefined ? [] : (robotParts[robot] ?? [])) {
			if (!parts.has(part.name)) {
				parts.set(part.name, part);
			}
		}
	}
	return [...parts.values()];
}

/** Roles that move each of the parts */
export function partRoleOptions(parts: readonly PartEntry[]): RoleOption[] {
	return parts.map(({ name }) => ({ id: partRoleId(name), label: `${name} part` }));
}

/**
 * The parts an entry can move: any part for a `Pose3d`, parts with an axis for a number, and parts that turn for a
 * `Rotation2d`. See "Part axis roles" in the robot widget's spec.
 */
export function partsMovedBy(entry: Pick<Entry, 'kind' | 'type'>, parts: readonly PartEntry[]): PartEntry[] {
	if (entry.type === 'struct:Pose3d') {
		return [...parts];
	}
	if (entry.kind === 'number') {
		return parts.filter(({ axis }) => axis !== undefined);
	}
	return entry.type === 'struct:Rotation2d' ? parts.filter(({ axis }) => axis !== undefined && isAngleAxis(axis)) : [];
}

/** A robot widget's roles for a `Pose3d` entry, the part whose entry it is first, or "No part" first when it isn't one */
export function partRoles(entryName: string, parts: readonly PartEntry[]): RoleOption[] {
	const roles = partRoleOptions(parts);
	const own = parts.findIndex(({ entry }) => entry === entryName);
	return own === -1 ? [noPart, ...roles] : [roles[own]!, ...roles.toSpliced(own, 1), noPart];
}

/**
 * The part role a binding infers from `partRoles()`, its part's or "No part", even when another binding of its entry
 * moves that part. Another part's role would move a part by the wrong entry. `undefined` for roles that aren't parts.
 */
export function inferPartRole(roles: readonly RoleOption[]): RoleOption | undefined {
	const [first] = roles;
	return first === noPart || partOf(first?.id) !== undefined ? first : undefined;
}

/**
 * The bindings a widget lists from its robots' configs before the user changes them, from its `saved` bindings: a
 * robot widget's robot's parts, and each field robot's, connected to it and from its source
 */
export function configBindings(
	widget: Widget | undefined,
	saved: readonly Binding[],
	robotParts: RobotParts = robotPartsStore.get(),
): Binding[] {
	const withEntries = (robot: string | undefined) =>
		(robot === undefined ? [] : (robotParts[robot] ?? [])).flatMap(({ name, entry }) =>
			entry === undefined ? [] : [{ name, entry }],
		);
	if (widget?.type === 'robot') {
		return withEntries(pickedOption(widget, widgetOptions.robot.robot)).map(({ name, entry }) => ({
			id: listedId(name),
			name: entry,
			role: partRoleId(name),
		}));
	}
	if (widget?.type !== 'field') {
		return [];
	}
	const pins = new Map(saved.map(({ id, pin }) => [id, pin]));
	return [...fieldRobots(widget, saved)].flatMap(([owner, robot]) => {
		const pin = pins.get(owner);
		return withEntries(robot).map(({ name, entry }) => {
			const binding: Binding = { id: listedId(name, owner), name: entry, role: partRoleId(name), sources: [owner] };
			// Left out when it isn't pinned, so it's the same as when it's saved
			if (pin !== undefined) {
				binding.pin = pin;
			}
			return binding;
		});
	});
}

/**
 * Whether a binding is listed for a field binding that isn't drawn as a robot, ex. a path or a ghost, which don't list
 * parts. Which are robots is found in `resolved`.
 */
export function isStrayPart(id: string, resolved: readonly Pick<WidgetBinding, 'id' | 'role'>[]): boolean {
	const owner = listedOwner(id);
	return owner !== undefined && resolved.find((binding) => binding.id === owner)?.role?.id !== 'robot';
}

/** Resolved bindings without the ones listed for field bindings that aren't robots, see `isStrayPart()` */
export function withoutStrayParts<T extends Pick<WidgetBinding, 'id' | 'role'>>(resolved: readonly T[]): T[] {
	return resolved.filter(({ id }) => !isStrayPart(id, resolved));
}
