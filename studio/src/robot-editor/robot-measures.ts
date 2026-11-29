// Where the Robot editor places the model and how big it says the robot is, from nodes of the model
import { Box3, type Matrix4, Vector3 } from 'three';
import { type EditorModel, nodeBounds } from '@/robot-editor/editor-model';
import { editRobot } from '@/robot-editor/editor-state';
import { placedMeshBounds, recenter } from '@/robot-editor/orient';
import { round } from '@/robot-editor/part-edits';
import type { RobotJson } from '@/three/project-schema';

function unionOf(model: EditorModel, nodes: readonly number[], mount: Matrix4): Box3 {
	const bounds = nodeBounds(model, mount);
	return nodes.reduce((all, node) => all.union(bounds[node]!), new Box3());
}

/** Move the model so nodes are centered on the robot's origin, front to back and side to side */
export function centerModelOn(model: EditorModel, nodes: readonly number[]): void {
	editRobot((json) => ({
		...json,
		mount: recenter(json.mount, placedMeshBounds(model, json.mount, nodes), 'bounds'),
	}));
}

/** Whether nodes are centered on the robot's origin, as `centerModelOn()` leaves them */
export function isCenteredOn(model: EditorModel, nodes: readonly number[], mount: Matrix4): boolean {
	const center = unionOf(model, nodes, mount).getCenter(new Vector3());
	// Mounts are rounded to a tenth of a millimeter
	return Math.abs(center.x) < 1e-4 && Math.abs(center.y) < 1e-4;
}

/** Nodes' length and width in robot coordinates, as `dimensions` are written */
function sizeOf(model: EditorModel, nodes: readonly number[], mount: Matrix4) {
	const size = unionOf(model, nodes, mount).getSize(new Vector3());
	return { length: round(size.x), width: round(size.y) };
}

/** Set the robot's dimensions to nodes' length and width */
export function setDimensionsFrom(model: EditorModel, nodes: readonly number[], mount: Matrix4): void {
	const dimensions = sizeOf(model, nodes, mount);
	editRobot((json) => ({ ...json, dimensions }));
}

/** The robot's `dimensions` as a length and width, `undefined` when they're left out */
function dimensionsOf(robot: RobotJson): { length: number; width: number } | undefined {
	return typeof robot.dimensions === 'number'
		? { length: robot.dimensions, width: robot.dimensions }
		: robot.dimensions;
}

/** Whether the robot's dimensions are the size of nodes */
export function isSizeOf(model: EditorModel, robot: RobotJson, nodes: readonly number[], mount: Matrix4): boolean {
	const dimensions = dimensionsOf(robot);
	const size = sizeOf(model, nodes, mount);
	return dimensions?.length === size.length && dimensions.width === size.width;
}

/**
 * What the robot's dimensions were measured from, a node or the whole model, found by its size where the mount places
 * it. The first node in the tree is used when several are the same size.
 */
export function measuredFrom(model: EditorModel, robot: RobotJson, mount: Matrix4): number | 'model' | undefined {
	if (dimensionsOf(robot) === undefined) {
		return undefined;
	}
	if (isSizeOf(model, robot, model.roots, mount)) {
		return 'model';
	}
	const index = model.nodes.findIndex((_, node) => isSizeOf(model, robot, [node], mount));
	return index === -1 ? undefined : index;
}
