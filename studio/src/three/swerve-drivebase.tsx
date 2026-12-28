import {
	BoxGeometry,
	type BufferGeometry,
	Color,
	CylinderGeometry,
	Euler,
	ExtrudeGeometry,
	Float32BufferAttribute,
	Matrix4,
	Path,
	Quaternion,
	Shape,
	ShapeGeometry,
	Vector2,
	Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { defaultRobotDimensions, type RobotDimensions } from '@doglog/dashboards/three/project-schema';
import { seeThrough } from '@/three/see-through';
import { useThemeColor } from '@/three/theme';

// A swerve drivebase in the style of KrayonCAD's swerve drive: a rounded bumper, box tube frame rails, a bellypan,
// and four modules with a drive and a steer motor each. Meters, +X front, +Y left, +Z up.

const bumperThickness = 0.085;
const bumperHeight = 0.127;
const bumperBottom = 0.03;
/** Radius of the bumper's rounded edges, like its pool noodles */
const bumperRound = 0.03;
/** 2x1 box tube, standing on its narrow side */
const tubeWidth = 0.0254;
const tubeHeight = 0.0508;
const frameBottom = 0.04;
const frameTop = frameBottom + tubeHeight;
const bellypanThickness = 0.005;
const moduleSize = 0.127;
const moduleThickness = 0.018;
const wheelRadius = 0.0508;
const wheelWidth = 0.038;
const driveMotor = { radius: 0.03, height: 0.06 };
const steerMotor = { radius: 0.021, height: 0.05, offset: 0.038 };

const colors = { frame: '#9b9b9b', bellypan: '#c8c8c8', module: '#7c7c7c', motor: '#505050', wheel: '#3a3a3a' };
const arrowColor = '#151515';

/** Half of a rectangle's length along X and width along Y */
type Half = readonly [x: number, y: number];

function roundedRect<T extends Path>(path: T, [halfX, halfY]: Half, radius: number): T {
	for (const [corner, [x, y]] of [
		[1, 1],
		[-1, 1],
		[-1, -1],
		[1, -1],
	].entries()) {
		path.absarc(
			x! * (halfX - radius),
			y! * (halfY - radius),
			radius,
			(corner * Math.PI) / 2,
			((corner + 1) * Math.PI) / 2,
		);
	}
	return path;
}

function bumperGeometry(half: Half, frameHalf: Half): BufferGeometry {
	const shape = roundedRect(new Shape(), half, 0.07);
	shape.holes.push(roundedRect(new Path(), frameHalf, 0.005));
	const geometry = new ExtrudeGeometry(shape, {
		depth: bumperHeight - bumperRound * 2,
		bevelThickness: bumperRound,
		bevelSize: bumperRound,
		// Keeps the bevel inside the outline instead of growing it
		bevelOffset: -bumperRound,
		bevelSegments: 6,
		curveSegments: 12,
	});
	geometry.translate(0, 0, bumperBottom + bumperRound);
	// Shared vertices get smooth normals, so the rounded edges are shaded smoothly instead of in facets
	geometry.deleteAttribute('uv');
	geometry.deleteAttribute('normal');
	const smooth = mergeVertices(geometry);
	smooth.computeVertexNormals();
	return smooth;
}

/** A flat arrow toward the robot's front, shaped like the swerve widget's arrows with rounded corners */
function arrowGeometry(): BufferGeometry {
	const [tail, neck, tip] = [-0.15, 0.03, 0.15];
	const [shaft, head] = [0.019, 0.072];
	const corners = [
		[tail, shaft],
		[neck, shaft],
		[neck, head],
		[tip, 0],
		[neck, -head],
		[neck, -shaft],
		[tail, -shaft],
	].map(([x = 0, y = 0]) => new Vector2(x, y));
	const shape = new Shape();
	for (const [index, corner] of corners.entries()) {
		// Cuts each corner from a point before it to a point after it, curving through it
		const before = corners
			.at(index - 1)!
			.clone()
			.sub(corner)
			.setLength(0.008)
			.add(corner);
		const after = corners[(index + 1) % corners.length]!.clone().sub(corner).setLength(0.008).add(corner);
		if (index === 0) {
			shape.moveTo(before.x, before.y);
		} else {
			shape.lineTo(before.x, before.y);
		}
		shape.quadraticCurveTo(corner.x, corner.y, after.x, after.y);
	}
	const geometry = new ShapeGeometry(shape, 6);
	// Just above the bellypan
	geometry.translate(0, 0, frameBottom + bellypanThickness + 0.002);
	return geometry;
}

const arrow = arrowGeometry();

/** One of the frame's or modules' parts, its geometry placed in the robot */
type Part = {
	color: string;
	geometry: BufferGeometry;
	position: readonly [number, number, number];
	rotation?: readonly [number, number, number];
	scale?: readonly [number, number, number];
};

const corners = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1],
] as const;

function framePartsOf(x: number, y: number): Part[] {
	const box = new BoxGeometry();
	const parts: Part[] = [
		...[
			{ position: [x - tubeWidth / 2, 0], size: [tubeWidth, y * 2] },
			{ position: [-x + tubeWidth / 2, 0], size: [tubeWidth, y * 2] },
			{ position: [0, y - tubeWidth / 2], size: [x * 2 - tubeWidth * 2, tubeWidth] },
			{ position: [0, -y + tubeWidth / 2], size: [x * 2 - tubeWidth * 2, tubeWidth] },
		].map(({ position: [px = 0, py = 0], size: [sx = 0, sy = 0] }): Part => ({
			color: colors.frame,
			geometry: box,
			position: [px, py, frameBottom + tubeHeight / 2],
			scale: [sx, sy, tubeHeight],
		})),
		{
			color: colors.bellypan,
			geometry: box,
			position: [0, 0, frameBottom + bellypanThickness / 2],
			scale: [(x - tubeWidth) * 2, (y - tubeWidth) * 2, bellypanThickness],
		},
	];
	// Module centers, with their plates over the frame's corners
	const [moduleX, moduleY] = [x - moduleSize / 2, y - moduleSize / 2];
	const wheel = new CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 32);
	const motors = [{ ...driveMotor, offset: 0 }, steerMotor].map(({ radius, height, offset }) => ({
		height,
		offset,
		geometry: new CylinderGeometry(radius, radius, height, 32),
	}));
	for (const [sx, sy] of corners) {
		const [cx, cy] = [sx * moduleX, sy * moduleY];
		// Cylinders are along Y, which is the wheel's axle when it points forward
		parts.push(
			{ color: colors.wheel, geometry: wheel, position: [cx, cy, wheelRadius] },
			{
				color: colors.module,
				geometry: box,
				position: [cx, cy, frameTop + moduleThickness / 2],
				scale: [moduleSize, moduleSize, moduleThickness],
			},
			// Motors stand up on the module, the steer motor toward the robot's center
			...motors.map(({ geometry, height, offset }): Part => ({
				color: colors.motor,
				geometry,
				position: [cx - sx * offset, cy - sy * offset, frameTop + moduleThickness + height / 2],
				rotation: [Math.PI / 2, 0, 0],
			})),
		);
	}
	return parts;
}

/**
 * The frame's and modules' parts as one mesh colored by its vertices, so they're drawn at once instead of in a draw call
 * for each part
 */
function mergeParts(parts: readonly Part[]): BufferGeometry {
	const matrix = new Matrix4();
	const color = new Color();
	const geometries = parts.map(({ color: hex, geometry, position, rotation = [0, 0, 0], scale = [1, 1, 1] }) => {
		matrix.compose(
			new Vector3(...position),
			new Quaternion().setFromEuler(new Euler(...rotation)),
			new Vector3(...scale),
		);
		const placed = geometry.clone().applyMatrix4(matrix);
		placed.deleteAttribute('uv');
		color.set(hex);
		const count = placed.getAttribute('position').count;
		placed.setAttribute(
			'color',
			new Float32BufferAttribute(Array.from({ length: count }, () => color.toArray()).flat(), 3),
		);
		return placed;
	});
	const geometry = mergeGeometries(geometries);
	for (const placed of geometries) {
		placed.dispose();
	}
	return geometry;
}

type Drivebase = {
	readonly bumper: BufferGeometry;
	/** The frame and modules, see `mergeParts()` */
	readonly parts: BufferGeometry;
};

/** Drivebases by their dimensions, robots of the same size share geometry */
const drivebases = new Map<string, Drivebase>();

function drivebaseOf({ length, width }: RobotDimensions): Drivebase {
	const key = `${length}x${width}`;
	let drivebase = drivebases.get(key);
	if (drivebase === undefined) {
		// The frame's half length and width, inside the bumpers
		const x = length / 2 - bumperThickness;
		const y = width / 2 - bumperThickness;
		drivebase = { bumper: bumperGeometry([length / 2, width / 2], [x, y]), parts: mergeParts(framePartsOf(x, y)) };
		drivebases.set(key, drivebase);
	}
	return drivebase;
}

/** A see-through drivebase doesn't hide what's behind it */
const materialProps = (opacity: number) => ({ ...seeThrough(opacity), depthWrite: opacity === 1 });

/**
 * A swerve drivebase drawn without a model, `dimensions` with its bumpers in `color` or the theme's primary color.
 * Ghosts are drawn with an `opacity` below 1.
 */
export function SwerveDrivebase({
	color,
	opacity = 1,
	dimensions = defaultRobotDimensions,
}: {
	color?: string;
	opacity?: number;
	dimensions?: RobotDimensions;
}) {
	const primary = useThemeColor('var(--color-accent)');
	const bumperColor = color ?? primary;
	const { bumper, parts } = drivebaseOf(dimensions);
	return (
		<group>
			<mesh geometry={bumper}>
				<meshStandardMaterial key={opacity} color={bumperColor} {...materialProps(opacity)} />
			</mesh>
			<mesh geometry={parts}>
				<meshStandardMaterial key={opacity} vertexColors {...materialProps(opacity)} />
			</mesh>
			{/* See-through objects are drawn farthest first by their centers, which would blend a ghost's parts over its arrow */}
			<mesh geometry={arrow} renderOrder={opacity < 1 ? 1 : 0}>
				<meshBasicMaterial key={opacity} color={arrowColor} {...materialProps(opacity)} />
			</mesh>
		</group>
	);
}
