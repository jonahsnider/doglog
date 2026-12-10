// Shows the axis the selected part's entry moves it on, a ring for a turn and an arrow for a slide, on its pivot
import { useSelector } from '@tanstack/react-store';
import { type Claims, selectedPart } from '@/robot-editor/editor-model';
import { selectionAtom } from '@/robot-editor/editor-state';
import { isAngleAxis, namedParts, type RobotJson, type TransformAxis } from '@doglog/dashboards/three/project-schema';
import { transformMatrix } from '@/three/poses';
import { useThemeColor } from '@/three/theme';

/** Turns from the shape's own axis, Z for the ring and Y for the arrow, to each axis of the pivot */
const ringTurns: Record<TransformAxis, [number, number, number]> = {
	x: [0, Math.PI / 2, 0],
	roll: [0, Math.PI / 2, 0],
	y: [Math.PI / 2, 0, 0],
	pitch: [Math.PI / 2, 0, 0],
	z: [0, 0, 0],
	yaw: [0, 0, 0],
};
const arrowTurns: Record<TransformAxis, [number, number, number]> = {
	x: [0, 0, -Math.PI / 2],
	roll: [0, 0, -Math.PI / 2],
	y: [0, 0, 0],
	pitch: [0, 0, 0],
	z: [Math.PI / 2, 0, 0],
	yaw: [Math.PI / 2, 0, 0],
};

const ringRadius = 0.08;
const arrowLength = 0.15;
const headLength = 0.04;

export function AxisMarker({ robot, claims }: { robot: RobotJson; claims: Claims }) {
	const color = useThemeColor('var(--color-accent)');
	const selection = useSelector(selectionAtom);
	const index = selectedPart(robot, claims, selection);
	const part = index === undefined ? undefined : namedParts(robot.parts)[index];
	if (part?.axis === undefined) {
		return null;
	}
	// Drawn over the robot, so it shows inside the part
	const material = <meshBasicMaterial color={color} depthTest={false} transparent />;
	return (
		<group matrix={transformMatrix(part.origin)} matrixAutoUpdate={false}>
			{isAngleAxis(part.axis) ? (
				<mesh rotation={ringTurns[part.axis]} renderOrder={1}>
					<torusGeometry args={[ringRadius, 0.003, 8, 64]} />
					{material}
				</mesh>
			) : (
				<group rotation={arrowTurns[part.axis]}>
					<mesh position={[0, (arrowLength - headLength) / 2, 0]} renderOrder={1}>
						<cylinderGeometry args={[0.003, 0.003, arrowLength - headLength, 8]} />
						{material}
					</mesh>
					<mesh position={[0, arrowLength - headLength / 2, 0]} renderOrder={1}>
						<coneGeometry args={[0.012, headLength, 16]} />
						{material}
					</mesh>
				</group>
			)}
		</group>
	);
}
