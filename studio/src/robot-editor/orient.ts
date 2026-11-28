// Guesses how a robot's CAD model is placed on the robot: which way is up and front, where its drivebase's center is,
// and where the floor is, see "Orient a new robot's model" in the Robot editor's spec
import { Box3, Euler, Matrix4, Vector3 } from 'three';
import type { EditorModel } from '@/robot-editor/editor-model';
import { round } from '@/robot-editor/part-edits';
import { isMesh } from '@/three/robot-loading';
import { type Transform, transformMatrix } from '@/three/poses';

export const axes = ['+x', '-x', '+y', '-y', '+z', '-z'] as const;
export type Axis = (typeof axes)[number];

/** How far above the lowest point a mesh can reach down and still touch the floor, ex. a wheel */
const floorTolerance = 0.01;

function vectorOf(axis: Axis): Vector3 {
	return new Vector3().setComponent(['x', 'y', 'z'].indexOf(axis.slice(1)), axis.startsWith('+') ? 1 : -1);
}

/** The axis a vector points along, `undefined` when it's between them */
function axisOf(vector: Vector3): Axis | undefined {
	return axes.find((axis) => vectorOf(axis).distanceTo(vector) < 1e-3);
}

/** The axes that can be the front once `up` is up */
export function frontChoices(up: Axis): Axis[] {
	return axes.filter((axis) => axis[1] !== up[1]);
}

/** The rotation that turns `up` to +Z and `front` to +X, the robot's up and front */
export function orientation(up: Axis, front: Axis): Matrix4 {
	const z = vectorOf(up);
	const x = vectorOf(front);
	const y = z.clone().cross(x);
	// Its rows are the model's directions that end up along each of the robot's axes
	return new Matrix4().set(x.x, x.y, x.z, 0, y.x, y.y, y.z, 0, z.x, z.y, z.z, 0, 0, 0, 0, 1);
}

/** The up and front axes a mount turns to the robot's, `undefined` for a rotation between axes */
export function orientationOf(mount: Transform | undefined): { up: Axis; front: Axis } | undefined {
	const inverse = new Matrix4().extractRotation(transformMatrix(mount)).invert();
	const up = axisOf(new Vector3(0, 0, 1).applyMatrix4(inverse));
	const front = axisOf(new Vector3(1, 0, 0).applyMatrix4(inverse));
	return up && front ? { up, front } : undefined;
}

const degrees = (radians: number) => round((radians * 180) / Math.PI);

/** A matrix as a config transform, in meters and degrees, leaving out values that are 0 */
export function transformOf(matrix: Matrix4): Transform {
	const position = new Vector3().setFromMatrixPosition(matrix);
	const rotation = new Euler().setFromRotationMatrix(matrix, 'ZYX');
	const values = {
		x: round(position.x),
		y: round(position.y),
		z: round(position.z),
		roll: degrees(rotation.x),
		pitch: degrees(rotation.y),
		yaw: degrees(rotation.z),
	};
	return Object.fromEntries(Object.entries(values).filter(([, value]) => value !== 0));
}

/** Each mesh's bounds once `rotation` turns the model */
function meshBounds(model: EditorModel, rotation: Matrix4): Box3[] {
	model.root.matrix.copy(rotation);
	model.root.matrixAutoUpdate = false;
	model.root.updateMatrixWorld(true);
	const boxes: Box3[] = [];
	model.root.traverse((object) => {
		if (isMesh(object)) {
			boxes.push(new Box3().setFromObject(object));
		}
	});
	return boxes;
}

/**
 * The center of a drivebase in X and Y, from the meshes that reach down to the floor, ex. its wheels: the middle of
 * their centers, so mechanisms that stick out past the frame don't move it
 */
export function drivebaseCenter(boxes: readonly Box3[]): { x: number; y: number; floor: number } | undefined {
	const floor = Math.min(...boxes.map(({ min }) => min.z));
	const centers = boxes.filter(({ min }) => min.z <= floor + floorTolerance).map((box) => box.getCenter(new Vector3()));
	if (centers.length === 0) {
		return undefined;
	}
	const middle = new Box3().setFromPoints(centers).getCenter(new Vector3());
	return { x: middle.x, y: middle.y, floor };
}

/** A mount that turns the model to `up` and `front`, with its drivebase centered on the origin, resting on the floor */
export function guessMount(model: EditorModel, up: Axis, front: Axis): Transform {
	const rotation = orientation(up, front);
	const center = drivebaseCenter(meshBounds(model, rotation));
	const offset =
		center === undefined ? new Matrix4() : new Matrix4().makeTranslation(-center.x, -center.y, -center.floor);
	return transformOf(offset.multiply(rotation));
}

const guessedUp = new WeakMap<EditorModel, Axis>();

/** The axis the model is shortest along, which is usually up for a robot, pointing up */
export function guessUp(model: EditorModel): Axis {
	let up = guessedUp.get(model);
	if (up === undefined) {
		const bounds = meshBounds(model, new Matrix4()).reduce((all, box) => all.union(box), new Box3());
		const size = bounds.getSize(new Vector3());
		if (size.z <= size.x && size.z <= size.y) {
			up = '+z';
		} else {
			up = size.y <= size.x ? '+y' : '+x';
		}
		guessedUp.set(model, up);
	}
	return up;
}

/** Move a mount so the given meshes' drivebase is centered, or nodes are centered, keeping its rotation */
export function recenter(
	mount: Transform | undefined,
	boxes: readonly Box3[],
	on: 'drivebase' | 'bounds' | 'floor',
): Transform {
	const matrix = transformMatrix(mount);
	if (boxes.length === 0) {
		return transformOf(matrix);
	}
	const bounds = boxes.reduce((all, box) => all.union(box), new Box3());
	const drivebase = drivebaseCenter(boxes);
	let move = new Vector3(0, 0, -bounds.min.z);
	if (on === 'drivebase' && drivebase) {
		move = new Vector3(-drivebase.x, -drivebase.y, -drivebase.floor);
	} else if (on === 'bounds') {
		const center = bounds.getCenter(new Vector3());
		move = new Vector3(-center.x, -center.y, 0);
	}
	return transformOf(new Matrix4().makeTranslation(move.x, move.y, move.z).multiply(matrix));
}

/** Each mesh's bounds in robot coordinates, of the whole model or only inside `nodes` */
export function placedMeshBounds(model: EditorModel, mount: Transform | undefined, nodes?: readonly number[]): Box3[] {
	if (nodes === undefined) {
		return meshBounds(model, transformMatrix(mount));
	}
	meshBounds(model, transformMatrix(mount));
	const boxes: Box3[] = [];
	for (const node of nodes) {
		model.nodes[node]!.object.traverse((object) => {
			if (isMesh(object)) {
				boxes.push(new Box3().setFromObject(object));
			}
		});
	}
	return boxes;
}
