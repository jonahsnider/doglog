import type { EntryInfo } from '../../data/entry-kind.ts';
import type { PartEntry } from '../../three/robot-parts.ts';
import { partRoles, partsMovedBy } from '../config-bindings.ts';
import { widgetRoles } from '../widget-info.ts';
import type { RoleOption, WidgetBinding } from '../widget-definition.ts';

const { side, front, top, parts: partsRole } = widgetRoles.robot;

/** Robot plane a mechanism's canvas is drawn on: seen from the robot's right, from its front, or from above */
export type MechanismPlane = 'side' | 'front' | 'top';

/** The robot plane a mechanism is drawn on in 3D, XZ (seen from its side) first since it's inferred */
const planes: readonly (RoleOption & { id: MechanismPlane })[] = [side, front, top];

const parts: readonly RoleOption[] = [partsRole];

export function robotRoles(entry: EntryInfo, robotParts: readonly PartEntry[]): readonly RoleOption[] {
	if (entry.kind === 'mechanism2d') {
		return planes;
	}
	if (entry.type === 'struct:Pose3d') {
		return partRoles(entry.name, robotParts);
	}
	const moved = partsMovedBy(entry, robotParts);
	if (moved.length > 0) {
		return partRoles(entry.name, moved);
	}
	return entry.type === 'struct:Pose3d[]' ? parts : [];
}

export function mechanismPlane(binding: WidgetBinding): MechanismPlane {
	return planes.find((plane) => plane.id === binding.role?.id)?.id ?? 'side';
}
