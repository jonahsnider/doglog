import type { EntryInfo } from '../../data/entry-kind.ts';
import type { PartEntry } from '../../three/robot-parts.ts';
import { inferPartRole, partOf, partRoleOptions, partRoles, partsMovedBy } from '../config-bindings.ts';
import type { Connects, RoleOption, WidgetBinding } from '../widget-definition.ts';
import { gamePieceRoles, widgetRoles } from '../widget-info.ts';

const field = widgetRoles.field;

export type FieldRoleId = keyof typeof field;

const attachedRoles: ReadonlySet<string> = new Set(['parts', 'side', 'front', 'top'] satisfies FieldRoleId[]);

/** Whether a role is only drawn in 3D, on a robot, ex. a mechanism plane or a part role */
export const isAttachedRole = (id: string | undefined) =>
	id !== undefined && (attachedRoles.has(id) || partOf(id) !== undefined);

/** Whether a `Pose3d[]` entry is named like AdvantageKit's `Components`, which places a robot's parts */
export const isNamedLikeParts = (name: string) => /component/iu.test(name.slice(name.lastIndexOf('/') + 1));

/** Whether a role is only drawn in 3D */
export const is3dRole = (id: string | undefined) => id === 'camera' || isAttachedRole(id);

/** Whether a binding with this role can be drawn see-through. Parts and mechanisms follow the robot they're on instead. */
export const canGhost = (id: string | undefined) => id !== undefined && Object.hasOwn(field, id) && !isAttachedRole(id);

export type GamePiece = keyof typeof gamePieceRoles;
export const gamePieces = Object.values(gamePieceRoles).map(({ id }) => id);
export const isGamePiece = (role: string | undefined): role is GamePiece =>
	role !== undefined && Object.hasOwn(gamePieceRoles, role);

const pose: readonly FieldRoleId[] = ['robot', 'ghost', 'point', ...gamePieces];
const pose3d: readonly FieldRoleId[] = ['robot', 'ghost', 'point', 'camera', ...gamePieces];
const translation: readonly FieldRoleId[] = ['point', ...gamePieces];
const poseArray: readonly FieldRoleId[] = ['points', 'path', ...gamePieces];
const pose3dArray: readonly FieldRoleId[] = ['points', 'path', 'parts', ...gamePieces];
const mechanism: readonly FieldRoleId[] = ['side', 'front', 'top'];
const translationArray: readonly FieldRoleId[] = ['path', 'points', ...gamePieces];
const shape: readonly FieldRoleId[] = ['shape'];

/** Roles each type can take, the inferred one first */
const typeRoles: Partial<Record<string, readonly FieldRoleId[]>> = {
	'struct:Pose2d': pose,
	'struct:Pose3d': pose3d,
	'struct:Pose2d[]': poseArray,
	'struct:Pose3d[]': pose3dArray,
	'struct:Translation2d': translation,
	'struct:Translation3d': translation,
	'struct:Translation2d[]': translationArray,
	'struct:Translation3d[]': translationArray,
	'struct:Rectangle2d': shape,
	'struct:Rectangle2d[]': shape,
	'struct:Ellipse2d': shape,
	'struct:Ellipse2d[]': shape,
};

/**
 * Roles an entry can take on the field, the inferred one first, with roles for `parts` of the widget's robots for single
 * `Pose3d` entries. None if the field doesn't accept it.
 */
export function fieldRoles(entry: EntryInfo, parts: readonly PartEntry[] = []): RoleOption[] {
	let ids = entry.kind === 'mechanism2d' ? mechanism : (typeRoles[entry.type] ?? []);
	const lastName = entry.name.slice(entry.name.lastIndexOf('/') + 1);
	// Arrays named like PathPlanner's `activePath` or Choreo's `Trajectory` are paths, not separate points
	const first = ids.includes('parts') && isNamedLikeParts(entry.name) ? 'parts' : undefined;
	const inferred = first ?? (ids.includes('path') && /path|trajectory/iu.test(lastName) ? 'path' : undefined);
	if (inferred !== undefined) {
		ids = [inferred, ...ids.filter((id) => id !== inferred)];
	}
	const options = ids.map((id) => ({ id, label: field[id].label, manualOnly: isGamePiece(id) }));
	if (entry.type === 'struct:Pose3d') {
		return [...options, ...partRoleOptions(parts)];
	}
	// Numbers only move parts on the field, the one whose entry it is first
	const moved = partsMovedBy(entry, parts);
	return moved.length > 0 ? [...options, ...partRoles(entry.name, moved)] : options;
}

/** The first pose is drawn as a robot, and later ones as ghosts, ex. a setpoint added after the robot's pose */
export function inferFieldRole(
	options: readonly RoleOption[],
	earlier: readonly WidgetBinding[],
): RoleOption | undefined {
	if (!options.some((option) => option.id === 'robot')) {
		return inferPartRole(options);
	}
	const anotherPose = earlier.some((binding) => binding.roles.some((option) => option.id === 'robot'));
	return options.find((option) => option.id === (anotherPose ? 'ghost' : 'robot'));
}

const connects: Partial<Record<string, Connects>> = {
	robot: 'carrier',
	ghost: 'carrier',
	point: 'single',
	points: 'many',
	path: 'many',
	parts: 'attached',
	side: 'attached',
	front: 'attached',
	top: 'attached',
};

/**
 * Single poses and translations can be connected to anything but shapes, which can't be connected, and parts and
 * mechanisms are attached to robots and ghosts
 */
export function fieldConnects(binding: WidgetBinding): Connects | undefined {
	if (isGamePiece(binding.role?.id)) {
		return binding.entry?.type.endsWith('[]') ? 'many' : 'single';
	}
	return partOf(binding.role?.id) === undefined ? binding.role && connects[binding.role.id] : 'attached';
}
