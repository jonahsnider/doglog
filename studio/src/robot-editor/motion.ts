// A robot's parts swept through their limits, see "Preview range of motion" in the Robot editor's spec
import { Euler, Vector3 } from 'three';
import { type Entry, getEntry } from '@/data/data-store';
import {
	isAngleAxis,
	namedParts,
	type PartJson,
	type RobotJson,
	transformAxes,
} from '@doglog/dashboards/three/project-schema';
import { type Transform, transformMatrix } from '@/three/poses';
import { axisUnit, type PartPose } from '@/three/robot-config';

type Axis = (typeof transformAxes)[number];
type Pose = Record<Axis, number>;

/** How long a part takes to go from its lower limits to its upper ones and back, in seconds */
const sweepSeconds = 4;

const degrees = (radians: number) => (radians * 180) / Math.PI;

/** A part's pivot where the CAD placed it, as a logged pose would place it: in its parent's pivot frame if it has one */
export function cadPose(parts: RobotJson['parts'], part: PartJson): Pose {
	const parent = part.parent === undefined ? undefined : parts?.[part.parent];
	const local = transformMatrix(part.origin);
	if (parent) {
		local.premultiply(transformMatrix(parent.origin).invert());
	}
	const position = new Vector3().setFromMatrixPosition(local);
	const rotation = new Euler().setFromRotationMatrix(local, 'ZYX');
	return {
		x: position.x,
		y: position.y,
		z: position.z,
		roll: degrees(rotation.x),
		pitch: degrees(rotation.y),
		yaw: degrees(rotation.z),
	};
}

/** A part's limits as transforms, with a part with an axis's numbers on that axis */
export function limitsOf(part: PartJson): { min: Transform | undefined; max: Transform | undefined } {
	const { axis } = part;
	const transform = (limit: PartJson['min']): Transform | undefined =>
		typeof limit === 'number' ? (axis === undefined ? undefined : { [axis]: limit }) : limit;
	return { min: transform(part.min), max: transform(part.max) };
}

/** The step of a number field in a part's unit, see `axisUnit()` */
export function axisStep({ label }: { readonly label: string }): number {
	if (label === '°') {
		return 1;
	}
	return label === 'in' ? 0.1 : 0.01;
}

/** The axes a part moves along in the preview, the ones with both limits */
export function sweptAxes(part: PartJson): Axis[] {
	const { min, max } = limitsOf(part);
	return transformAxes.filter((axis) => min?.[axis] !== undefined && max?.[axis] !== undefined);
}

/**
 * Each part's pose `seconds` into the preview: for a part with an axis, its value between its limits, and otherwise its
 * CAD pose with each axis that has both limits moved between them. It starts at the lower ones, and is `undefined` for
 * parts that don't move.
 */
export function sweptPoses(robot: RobotJson, seconds: number): PartPose[] {
	const along = (1 - Math.cos((2 * Math.PI * seconds) / sweepSeconds)) / 2;
	return namedParts(robot.parts).map((part) => {
		const axes = sweptAxes(part);
		if (axes.length === 0) {
			return undefined;
		}
		const { min, max } = limitsOf(part);
		const swept = (axis: Axis) => min![axis]! + (max![axis]! - min![axis]!) * along;
		if (part.axis !== undefined) {
			// In its unit, from where the CAD placed it
			const { scale } = axisUnit({ axis: part.axis, unit: part.unit }, getEntry(part.entry ?? ''));
			return (swept(part.axis) - (part.rest ?? 0)) * (part.ratio ?? 1) * scale;
		}
		const pose = cadPose(robot.parts, part);
		for (const axis of axes) {
			pose[axis] = swept(axis);
		}
		return transformMatrix(pose);
	});
}

/** Whether an entry can move a part: a number on its axis, a `Rotation2d` for an angle, or a `Pose3d` without an axis */
export function movesPart({ axis }: Pick<PartJson, 'axis'>, { kind, type }: Pick<Entry, 'kind' | 'type'>): boolean {
	if (axis === undefined) {
		return type === 'struct:Pose3d';
	}
	return kind === 'number' || (isAngleAxis(axis) && type === 'struct:Rotation2d');
}
