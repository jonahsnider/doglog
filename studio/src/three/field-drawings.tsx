// Poses drawn on the field's 3D scene, see `@/three/field-poses`
import { isGamePiece } from '@doglog/dashboards/widgets/field/roles';
import { GamePieces } from '@/three/game-pieces';
import { Line } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { type ReactNode, useLayoutEffect } from 'react';
import { PlaneGeometry, Vector3 } from 'three';
import type { Mechanism } from '@/data/mechanism';
import type { Value } from '@/data/samples';
import { CameraFrustum, type CameraImage, defaultCameraFov } from '@/three/camera-frustum';
import { FieldPoints } from '@/three/field-points';
import { anchor, coordinatesMatrix, fieldPoseMatrix, floorOffset, items, lifted } from '@/three/field-poses';
import { areaFill, circleSegments, unitCircle } from '@/three/field-shapes';
import { Mechanism3d } from '@/three/mechanism-3d';
import type { MechanismPlane } from '@doglog/dashboards/widgets/robot/roles';
import { useLoadedRobot } from '@/three/robot-loading';
import { type PartValue, partPoses } from '@/three/robot-config';
import { ghostOpacity, RobotModel } from '@/three/robot-model';
import { useRobotDimensions, useRobotProject } from '@/three/robot-projects';
import { SwerveDrivebase } from '@/three/swerve-drivebase';
import { seeThrough } from '@/three/see-through';
import { useThemeColor } from '@/three/theme';
import { readShape } from '@/widgets/field/data';
import type { FieldCoordinates, FieldSize } from '@/widgets/field/geometry';
import { defaultRobot } from '@/widgets/field/robots';
import { bindingColor } from '@/widgets/series-color';
import type { WidgetBinding } from '@/widgets/widget-type';

const lineWidth = 2.5;
/** Paths and connections are lines on their own, so they're drawn thicker than shape outlines */
const wideLineWidth = 5;

/** Where each of a path's poses is, lifted off the carpet */
function pathPoints(value: Value): Vector3[] {
	return items(value).map((item) => lifted(new Vector3().setFromMatrixPosition(fieldPoseMatrix(item))));
}

function Path({ value, color, opacity }: { value: Value; color: string; opacity: number }) {
	const points = pathPoints(value);
	return points.length >= 2 ? (
		<Line points={points} color={color} lineWidth={wideLineWidth} {...seeThrough(opacity)} />
	) : null;
}

/** As wide as `unitCircle` */
const square = new PlaneGeometry(2, 2);

function Shapes({ value, color, opacity }: { value: Value; color: string; opacity: number }) {
	return items(value).map((item, index) => {
		const { kind, center, xRadius, yRadius } = readShape(item);
		const outline =
			kind === 'rectangle'
				? [
						[xRadius, yRadius],
						[-xRadius, yRadius],
						[-xRadius, -yRadius],
						[xRadius, -yRadius],
						[xRadius, yRadius],
					]
				: Array.from({ length: circleSegments + 1 }, (_, step) => {
						const angle = (step / circleSegments) * 2 * Math.PI;
						return [Math.cos(angle) * xRadius, Math.sin(angle) * yRadius];
					});
		return (
			// oxlint-disable-next-line react/no-array-index-key -- Array items don't have IDs
			<group key={index} position={[center.x, center.y, floorOffset]} rotation={[0, 0, center.heading ?? 0]}>
				<Line
					points={outline.map(([x = 0, y = 0]) => [x, y, 0] as const)}
					color={color}
					lineWidth={lineWidth}
					{...seeThrough(opacity)}
				/>
				<mesh geometry={kind === 'rectangle' ? square : unitCircle} scale={[xRadius, yRadius, 1]}>
					<meshBasicMaterial {...areaFill(color, opacity)} />
				</mesh>
			</group>
		);
	});
}

/** What's drawn on a robot: its Robot, the poses of its parts, and its mechanisms */
export type RobotDrawing = {
	changeLoading: (delta: 1 | -1) => void;
	name: string;
	/** A `Pose3d[]` value placing parts by index */
	parts: Value | undefined;
	/** Values moving single parts by part name, ex. from their entries in the robot's config */
	partValues: ReadonlyMap<string, PartValue>;
	mechanisms: readonly { id: string; mechanism: Mechanism; plane: MechanismPlane }[];
};

/** A robot or ghost as its Robot, the swerve drivebase until a project's robot loads or when it can't */
function Robot({
	value,
	color,
	ghost,
	robot: { changeLoading, name, parts, partValues, mechanisms },
}: {
	value: Value;
	color: string;
	ghost: boolean;
	robot: RobotDrawing;
}) {
	const project = useRobotProject(name === defaultRobot ? '' : name);
	const { state } = useLoadedRobot(name === defaultRobot ? undefined : (project ?? undefined));
	const loading = name !== defaultRobot && (project === undefined || state?.status === 'loading');
	useLayoutEffect(() => {
		if (!loading) {
			return undefined;
		}
		changeLoading(1);
		return () => changeLoading(-1);
	}, [loading, changeLoading]);
	const dimensions = useRobotDimensions(name);
	const poses =
		state?.status === 'loaded' && state.robot
			? partPoses(state.robot.config.parts, parts, (part) => partValues.get(part))
			: [];
	const opacity = ghost ? ghostOpacity : 1;
	return (
		<group matrix={fieldPoseMatrix(value)} matrixAutoUpdate={false}>
			{state?.status === 'loaded' && state.robot ? (
				<RobotModel robot={state.robot} poses={poses} {...(ghost && { ghost: color })} />
			) : (
				<SwerveDrivebase color={color} opacity={opacity} dimensions={dimensions} />
			)}
			{mechanisms.map(({ id, mechanism, plane }) => (
				<Mechanism3d key={id} mechanism={mechanism} plane={plane} opacity={opacity} />
			))}
		</group>
	);
}

/** One binding's drawing, with lines to it from the bindings connected to it */
function FieldDrawing({
	binding,
	value,
	sources,
	bindingIndex,
	robot,
	image,
	onPoint,
}: {
	binding: WidgetBinding;
	value: Value;
	sources: readonly { binding: WidgetBinding; value: Value }[];
	bindingIndex: number;
	/** Set for robots and ghosts */
	robot?: RobotDrawing;
	/** The most recent frame of a live camera binding */
	image?: CameraImage;
	/** The pointer moved over or off of the drawing, ex. to remove its binding by middle-clicking it */
	onPoint: (bindingId: string, pointed: boolean) => void;
}) {
	const color = useThemeColor(bindingColor(binding, bindingIndex));
	const opacity = binding.ghost === true ? ghostOpacity : 1;
	const role = binding.role?.id;
	let drawing: ReactNode = null;
	if (robot) {
		drawing = (
			<group
				onPointerOver={(event: ThreeEvent<PointerEvent>) => {
					event.stopPropagation();
					onPoint(binding.id, true);
				}}
				onPointerOut={() => onPoint(binding.id, false)}
			>
				<Robot value={value} color={color} ghost={binding.ghost === true} robot={robot} />
			</group>
		);
	} else if (image) {
		return (
			<CameraFrustum
				pose={fieldPoseMatrix(value)}
				image={image}
				fov={binding.camera?.fov ?? defaultCameraFov}
				color={color}
				opacity={opacity}
			/>
		);
	} else if (isGamePiece(role)) {
		drawing = <GamePieces value={value} piece={role} opacity={opacity} />;
	} else if (role === 'point' || role === 'points') {
		drawing = (
			<FieldPoints
				value={value}
				color={color}
				cssOutline={bindingColor(binding, bindingIndex, 'outline')}
				opacity={opacity}
			/>
		);
	} else if (role === 'path') {
		drawing = <Path value={value} color={color} opacity={opacity} />;
	} else if (role === 'shape') {
		drawing = <Shapes value={value} color={color} opacity={opacity} />;
	}
	const ends = sources.length === 0 ? [] : items(value).map((item) => anchor(item, role));
	return (
		<>
			{drawing}
			{sources.map((source) => {
				const start = anchor(source.value, source.binding.role?.id);
				return ends.map((end, index) => (
					<Line
						// oxlint-disable-next-line react/no-array-index-key -- Array items don't have IDs
						key={`${source.binding.id}-${index}`}
						points={[start, end]}
						color={color}
						lineWidth={wideLineWidth}
					/>
				));
			})}
		</>
	);
}

export type FieldDrawingProps = Parameters<typeof FieldDrawing>[0];

/** Each binding's drawing, in the field `coordinates` poses are logged in, on a field of `size` */
export function FieldDrawings({
	coordinates,
	size,
	drawings,
}: {
	coordinates: FieldCoordinates;
	size: FieldSize;
	drawings: readonly FieldDrawingProps[];
}) {
	return (
		<group matrix={coordinatesMatrix(coordinates, size)} matrixAutoUpdate={false}>
			{drawings.map((drawing) => (
				<FieldDrawing key={drawing.binding.id} {...drawing} />
			))}
		</group>
	);
}
