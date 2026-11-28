// A robot's parts swept through their limits, see "Preview range of motion" in the Robot editor's spec
import { Euler, type Matrix4, Vector3 } from 'three';
import { namedParts, type PartJson, type RobotJson, transformAxes } from '@/three/project-schema';
import { transformMatrix } from '@/three/poses';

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

/** The axes a part moves along in the preview, the ones with both limits */
export function sweptAxes(part: PartJson): Axis[] {
	return transformAxes.filter((axis) => part.min?.[axis] !== undefined && part.max?.[axis] !== undefined);
}

/**
 * Each part's pose `seconds` into the preview: its CAD pose with each axis that has both limits moved between them,
 * starting at the lower ones, `undefined` for parts that don't move
 */
export function sweptPoses(robot: RobotJson, seconds: number): (Matrix4 | undefined)[] {
	const along = (1 - Math.cos((2 * Math.PI * seconds) / sweepSeconds)) / 2;
	return namedParts(robot.parts).map((part) => {
		const axes = sweptAxes(part);
		if (axes.length === 0) {
			return undefined;
		}
		const pose = cadPose(robot.parts, part);
		for (const axis of axes) {
			const lower = part.min![axis]!;
			pose[axis] = lower + (part.max![axis]! - lower) * along;
		}
		return transformMatrix(pose);
	});
}
