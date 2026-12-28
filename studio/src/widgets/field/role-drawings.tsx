import { gamePieces } from '@doglog/dashboards/widgets/field/roles';
import { GamePieces, Connections, Markers, Path, Robot, Shapes } from '@/widgets/field/shapes';
import type { ReactNode } from 'react';
import type { Entry } from '@/data/data-store';
import type { Value } from '@/data/samples';
import { readPose } from '@/widgets/field/data';
import { fieldRobot, isRobotBinding } from '@/widgets/field/robots';
import { bindingColor } from '@/widgets/series-color';
import { widgetRoles } from '@doglog/dashboards/widgets/widget-info';
import type { RoleOption } from '@doglog/dashboards/widgets/widget-definition';
import type { FieldRoleId } from '@doglog/dashboards/widgets/field/roles';
import type { WidgetBinding } from '@/widgets/widget-type';

/** `robot` is the robot a robot or ghost is drawn the size of, see `fieldRobot()` */
type Draw = (value: Value, color: string, outline: string, robot: string) => ReactNode;

const items = (value: Value): readonly unknown[] => (Array.isArray(value) ? value : [value]);
const poses = (value: Value) => items(value).map((item) => readPose(item));
const robotDrawing: Draw = (value, color, _outline, robot) => (
	<Robot pose={readPose(value)} color={color} robot={robot} />
);
const points: Draw = (value, color, outline) => <Markers poses={poses(value)} color={color} outline={outline} />;

const field = widgetRoles.field;

/** Marks and lines cover less than robots, so they're drawn stronger to stay visible */
const ghostOpacity = { robot: 0.35, other: 0.5 };
const otherSourceOpacity = 0.45;

const roles = [
	{ ...field.shape, draw: (value, color) => <Shapes values={items(value)} color={color} /> },
	{ ...field.path, draw: (value, color) => <Path poses={poses(value)} color={color} /> },
	...gamePieces.map((piece) => ({
		...field[piece],
		draw: (value: Value) => <GamePieces poses={poses(value)} piece={piece} />,
	})),
	{ ...field.points, draw: points },
	{ ...field.point, draw: points },
	{ ...field.ghost, draw: robotDrawing },
	{ ...field.robot, draw: robotDrawing },
] as const satisfies readonly (RoleOption & { draw: Draw })[];

/** Every layer, later ones are drawn on top. Connections are drawn from the bindings connected to another, not by a role. */
const drawOrder = [
	'shape',
	'path',
	'connections',
	...gamePieces,
	'points',
	'point',
	'ghost',
	'robot',
] as const satisfies readonly (FieldRoleId | 'connections')[];

/**
 * Every binding's drawing at the cursor in draw order, with lines from the bindings connected to it. Earlier bindings
 * are drawn on top of later ones with the same role.
 */
export function fieldDrawings(
	bindings: readonly WidgetBinding[],
	valueOf: (entry: Entry | undefined) => Value | undefined,
	/** The widget's `robot` option */
	widgetRobot: string,
): ReactNode[] {
	const layers: ReactNode[][] = drawOrder.map(() => []);
	bindings.forEach((binding, index) => {
		const role = roles.find((option) => option.id === binding.role?.id);
		const value = valueOf(binding.entry);
		if (role === undefined || value === undefined || binding.hidden) {
			return;
		}
		const color = bindingColor(binding, index);
		const opacity = binding.ghost === true ? ghostOpacity[isRobotBinding(binding) ? 'robot' : 'other'] : 1;
		const robot = fieldRobot(binding, bindings, widgetRobot);
		layers[drawOrder.indexOf(role.id)]!.push(
			// Right-clicking a drawing offers to remove its binding, middle-clicking removes it
			<g key={binding.id} data-binding-id={binding.id} opacity={opacity}>
				{role.draw(value, color, bindingColor(binding, index, 'outline'), robot)}
			</g>,
		);
		// The same entry from other sources is drawn faded, and under it since layers draw their last item first
		for (const other of binding.others) {
			const otherValue = valueOf(other.entry);
			if (otherValue !== undefined) {
				layers[drawOrder.indexOf(role.id)]!.push(
					<g
						key={`${binding.id}:${other.source.id}`}
						data-binding-id={binding.id}
						opacity={opacity * otherSourceOpacity}
					>
						{role.draw(otherValue, color, bindingColor(binding, index, 'outline'), robot)}
					</g>,
				);
			}
		}
		for (const source of binding.sources) {
			const sourceValue = source.hidden ? undefined : valueOf(source.entry);
			if (sourceValue !== undefined) {
				layers[drawOrder.indexOf('connections')]!.push(
					<Connections
						key={`${source.id}-${binding.id}`}
						from={readPose(sourceValue)}
						poses={poses(value)}
						color={color}
					/>,
				);
			}
		}
	});
	return layers.flatMap((layer) => layer.toReversed());
}
