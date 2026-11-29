// What the Robot editor does with nodes of the model, from the inspector or the node tree's menu
import { Box3, type Matrix4, Vector3 } from 'three';
import type { MenuEntry } from '@/components/app-context-menu';
import { boundsOf, type Claims, type EditorModel, nodeBounds, referenceOf } from '@/robot-editor/editor-model';
import { editRobot, menuNodesAtom, namePartAtom, selectionAtom } from '@/robot-editor/editor-state';
import { placedMeshBounds, recenter } from '@/robot-editor/orient';
import { addPart, round, setPartExclusions, updatePart } from '@/robot-editor/part-edits';
import { findNode } from '@/three/model-nodes';
import { namedParts, type NodeReference, type RobotJson } from '@/three/project-schema';

/** The center of nodes' bounds in robot coordinates, a new part's pivot */
export function centerOf(model: EditorModel, nodes: readonly number[], mount: Matrix4) {
	const center = boundsOf(model, nodes, mount)?.getCenter(new Vector3());
	return center && { x: round(center.x), y: round(center.y), z: round(center.z) };
}

/** Why nodes can't be claimed by a part, see "Which nodes can be claimed" in the spec */
export function claimProblem(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	nodes: readonly number[],
): string | undefined {
	const ambiguous = nodes.find((node) => model.nodes[node]!.ambiguous);
	if (ambiguous !== undefined) {
		const { name } = model.nodes[ambiguous]!;
		return `${name} can't be told apart from another "${name}" beside it, since the model doesn't record IDs.`;
	}
	const claimed = nodes.find((node) => claims.claimer[node] !== -1);
	return claimed === undefined
		? undefined
		: `${model.nodes[claimed]!.name} is already ${namedParts(robot.parts)[claims.claimer[claimed]!]!.name}'s.`;
}

/** The part a new part of nodes rides on: the one they're all inside, see "Create a part" in the spec */
export function newPartParent(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	nodes: readonly number[],
): string | undefined {
	// The part above each node, which is the part the node moves with unless it's claimed itself
	const owners = new Set(
		nodes.map((node) => {
			const { parent } = model.nodes[node]!;
			return parent === undefined ? -1 : claims.owner[parent]!;
		}),
	);
	const [owner] = owners;
	return owners.size === 1 && owner !== -1 ? namedParts(robot.parts)[owner!]?.name : undefined;
}

/** Make nodes a part, with its pivot at their center, and select it */
export function makePart(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	nodes: readonly number[],
	mount: Matrix4,
	name: string,
): void {
	const parent = newPartParent(model, claims, robot, nodes);
	const origin = centerOf(model, nodes, mount);
	const references = nodes.map((node) => referenceOf(model.nodes[node]!));
	editRobot((json) => addPart(json, name, { nodes: references, parent, origin }));
	selectionAtom.set({ nodes, part: name });
}

/** Set a part's pivot, limits, and the part it rides on back to what `makePart()` guesses from its nodes, `nodes` */
export function resetPart(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	name: string,
	nodes: readonly number[],
	mount: Matrix4,
): void {
	const parent = newPartParent(model, claims, robot, nodes);
	const origin = centerOf(model, nodes, mount);
	editRobot((json) =>
		updatePart(json, name, ({ nodes: references, exclude, model: file, entry }) => ({
			nodes: references,
			exclude,
			model: file,
			entry,
			parent,
			origin,
		})),
	);
}

/**
 * The part nodes can be excluded from, when they all move with it inside its nodes, or included back in, when it
 * excludes them all, see `exclude`
 */
export function exclusionOf(claims: Claims, nodes: readonly number[]): { part: number; excluded: boolean } | undefined {
	const [first] = nodes;
	if (first === undefined) {
		return undefined;
	}
	const excluder = claims.excluder[first]!;
	if (excluder !== -1) {
		return nodes.every((node) => claims.excluder[node] === excluder) ? { part: excluder, excluded: true } : undefined;
	}
	const within = claims.within[first]!;
	const movesWith = (node: number) =>
		claims.claimer[node] === -1 && claims.excluder[node] === -1 && claims.within[node] === within;
	return within !== -1 && nodes.every((node) => movesWith(node)) ? { part: within, excluded: false } : undefined;
}

/** Exclude nodes from a part, or include them back in it */
export function setExcluded(model: EditorModel, part: string, nodes: readonly number[], excluded: boolean): void {
	const changed = new Set(nodes);
	const isChanged = (reference: NodeReference) => {
		const node = findNode(model.nodes, reference);
		return node !== undefined && changed.has(model.nodes.indexOf(node));
	};
	editRobot((json) => {
		const exclude = json.parts?.[part]?.exclude ?? [];
		return setPartExclusions(
			json,
			part,
			excluded
				? [...exclude, ...nodes.map((node) => referenceOf(model.nodes[node]!))]
				: exclude.filter((reference) => !isChanged(reference)),
		);
	});
}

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

/** What can be done with nodes from their menu in the tree or 3D view, the right-clicked one or the selection it's in */
export function nodeMenu(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	mount: Matrix4,
	nodes: readonly number[],
): MenuEntry[] {
	const select = () => selectionAtom.set({ nodes, part: undefined });
	const problem = claimProblem(model, claims, robot, nodes);
	const claimer = nodes.length === 1 ? claims.claimer[nodes[0]!]! : -1;
	const part = claimer === -1 ? undefined : namedParts(robot.parts)[claimer]!.name;
	const exclusion = exclusionOf(claims, nodes);
	const exclusionPart = exclusion && namedParts(robot.parts)[exclusion.part]!.name;
	return [
		part === undefined
			? {
					label: 'Make part…',
					disabled: problem !== undefined,
					description: problem,
					// The part's name is typed in the inspector
					onSelect: () => {
						select();
						namePartAtom.set(true);
					},
				}
			: {
					label: `Select ${part}`,
					onSelect: () => selectionAtom.set({ nodes: claims.claimed[claimer]!, part }),
				},
		...(exclusion && exclusionPart !== undefined
			? [
					{
						label: exclusion.excluded ? `Include in ${exclusionPart}` : `Exclude from ${exclusionPart}`,
						onSelect: () => setExcluded(model, exclusionPart, nodes, !exclusion.excluded),
					},
				]
			: []),
		'separator',
		{
			label: 'Use as center',
			disabled: isCenteredOn(model, nodes, mount),
			onSelect: () => {
				select();
				centerModelOn(model, nodes);
			},
		},
		{
			label: 'Use as perimeter',
			disabled: isSizeOf(model, robot, nodes, mount),
			onSelect: () => {
				select();
				setDimensionsFrom(model, nodes, mount);
			},
		},
		...(nodes.length === 1
			? [
					'separator' as const,
					{
						label: 'Copy name',
						onSelect: () => void navigator.clipboard.writeText(model.nodes[nodes[0]!]!.name),
					},
				]
			: []),
	];
}

/** The 3D view's menu: for the nodes right-clicked, see `menuNodesAtom`, or to reset the view when it missed the robot */
export function sceneMenu(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	mount: Matrix4,
	resetView: () => void,
): MenuEntry[] {
	const nodes = menuNodesAtom.get();
	return nodes === undefined
		? [{ label: 'Reset view', onSelect: resetView }]
		: nodeMenu(model, claims, robot, mount, nodes);
}
