// Robot-frame geometry shared by the swerve widget and its shapes
import type { RobotDimensions } from '@doglog/dashboards/three/project-schema';

export const strokeWidth = 0.025;
export const headSize = 0.08;
export const labelOffset = 0.08;
export const positionLine = 0.25;

export function arcRadius(index: number) {
	return 0.2 + index * 0.06;
}

/** Bound all headings and speeds allowed by the bindings, independent of the current sample. */
export function drawingRadius(
	chassis: Point,
	moduleCorner: Point,
	rotates: boolean,
	hasModuleStates: boolean,
	speedCount: number,
) {
	const reach = (x: number, y: number) => (rotates ? Math.hypot(x, y) : Math.max(Math.abs(x), Math.abs(y)));
	// Upright two-letter labels extend about 0.06 beyond their centers.
	const labels = reach(chassis[0] + labelOffset, chassis[1] + labelOffset) + 0.06;
	const modules = reach(...moduleCorner) + (hasModuleStates ? fullArrow : positionLine + strokeWidth / 2);
	const arcs = speedCount > 0 ? arcRadius(speedCount - 1) + headSize : 0;
	return Math.max(labels, modules, arcs) + strokeWidth;
}

/** Robot-frame point: +x is the robot's front, +y is its left */
export type Point = readonly [x: number, y: number];

/** Half the chassis's length and width, shaped like the robot's dimensions with its longer side 1 long */
export function chassisHalf({ length, width }: RobotDimensions): Point {
	const longest = Math.max(length, width);
	return [length / longest / 2, width / longest / 2];
}

/** SVG coordinates of a robot-frame point, with the robot's front pointing up */
export function toSvg([x, y]: Point): Point {
	return [-y, -x];
}

export function move([x, y]: Point, angle: number, distance: number): Point {
	return [x + Math.cos(angle) * distance, y + Math.sin(angle) * distance];
}

/** How far modules sit inside the chassis's corners, like a real robot's */
const moduleInset = 0.14;
/** Arrow length at zero speed, so stopped modules still show a full-shape arrow past the wheel */
const baseArrow = 0.2;
const fullArrow = 0.55;

/** Front-left, front-right, back-left, back-right, matching WPILib's usual module order */
const moduleCorners: readonly Point[] = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1],
];

export function wheelCenters(chassis: Point) {
	return moduleCorners.map(([x, y]): Point => [x * (chassis[0] - moduleInset), y * (chassis[1] - moduleInset)]);
}

/** Arrow length for a speed, growing linearly from the base length so every speed difference is visible */
export function scaledArrowLength(speed: number, maxSpeed: number): number {
	return baseArrow + (maxSpeed > 0 ? (Math.abs(speed) / maxSpeed) * (fullArrow - baseArrow) : 0);
}
