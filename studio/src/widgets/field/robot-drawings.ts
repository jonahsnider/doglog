// What's drawn on each of the field's robots and ghosts in 3D, see `RobotDrawing`
import { useReducer } from 'react';
import type { Mechanism } from '@/data/mechanism';
import type { Value } from '@/data/samples';
import type { RobotDrawing } from '@/three/field-drawings';
import type { PartValue } from '@/three/robot-config';
import { partOf } from '@doglog/dashboards/widgets/config-bindings';
import { fieldRobot } from '@/widgets/field/robots';
import { isAttachedRole } from '@doglog/dashboards/widgets/field/roles';
import { mechanismPlane } from '@doglog/dashboards/widgets/robot/roles';
import type { WidgetBinding } from '@/widgets/widget-type';

/**
 * What's drawn on a robot or ghost binding: parts and mechanisms connected to it, or on the only robot when they aren't
 * connected. Each part is moved by the first binding in its role that has a value.
 */
export function useRobotDrawings(
	bindings: readonly WidgetBinding[],
	valueOf: (binding: WidgetBinding) => Value | undefined,
	mechanisms: ReadonlyMap<string, Mechanism | undefined>,
	widgetRobot: string,
) {
	const [loading, changeLoading] = useReducer((count: number, delta: 1 | -1) => count + delta, 0);
	const robots = bindings.filter((binding) => binding.role?.id === 'robot');
	const onlyRobot = robots.length === 1 ? robots[0] : undefined;
	const robotDrawing = (robot: WidgetBinding): RobotDrawing => {
		const attached = bindings.filter(
			(binding) =>
				isAttachedRole(binding.role?.id) &&
				!binding.hidden &&
				(binding.sources.length === 0 ? robot === onlyRobot : binding.sources.some(({ id }) => id === robot.id)),
		);
		const parts = attached.find((binding) => binding.role?.id === 'parts');
		const partValues = new Map<string, PartValue>();
		for (const binding of attached) {
			const part = partOf(binding.role?.id);
			const value = valueOf(binding);
			if (part !== undefined && value !== undefined && !partValues.has(part)) {
				partValues.set(part, { value, entry: binding.entry });
			}
		}
		return {
			changeLoading,
			name: fieldRobot(robot, bindings, widgetRobot),
			parts: parts && valueOf(parts),
			partValues,
			mechanisms: attached.flatMap((binding) => {
				const mechanism = binding.entry?.kind === 'mechanism2d' ? mechanisms.get(binding.name) : undefined;
				return mechanism ? [{ id: binding.id, mechanism, plane: mechanismPlane(binding) }] : [];
			}),
		};
	};
	return { robotDrawing, loadingRobots: loading > 0 };
}
