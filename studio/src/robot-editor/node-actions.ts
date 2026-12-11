// What the Robot editor does with nodes of the model, from the inspector or the node tree's menu
import { type Matrix4, Vector3 } from 'three';
import type { MenuEntry } from '@/components/app-context-menu';
import type { Claims, EditorModel } from '@/robot-editor/editor-model';
import { boundsOf } from '@/robot-editor/mesh-bounds';
import { editRobot, menuNodesAtom, namePartAtom, selectionAtom, toolAtom } from '@/robot-editor/editor-state';
import { addPart, round, setPartExclusions, setPartNodes, updatePart } from '@/robot-editor/part-edits';
import { centerModelOn, isCenteredOn, isSizeOf, setDimensionsFrom } from '@/robot-editor/robot-measures';
import { findNode } from '@/three/model-nodes';
import { type NodeReference, nodeTreeOf, referencesOf } from '@doglog/dashboards/three/node-tree';
import { namedParts, type RobotJson } from '@doglog/dashboards/three/project-schema';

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
	const references = nodes.map((node) => model.nodes[node]!.reference);
	// Most mechanisms turn around Y, ex. arms, hoods, and pivoting intakes
	editRobot((json) => addPart(json, name, { nodes: nodeTreeOf(references), axis: 'pitch', parent, origin }));
	selectionAtom.set({ nodes, part: name });
	// Box select is for picking a part's nodes, so it's done once they're a part
	if (toolAtom.get() === 'box') {
		toolAtom.set('select');
	}
}

/** Whether a reference is to one of nodes */
function refersTo(model: EditorModel, nodes: readonly number[]): (reference: NodeReference) => boolean {
	const set = new Set(nodes);
	return (reference) => {
		const node = findNode(model.nodes, reference);
		return node !== undefined && set.has(model.nodes.indexOf(node));
	};
}

/** Add nodes to a part's nodes */
export function addToPart(model: EditorModel, part: string, nodes: readonly number[]): void {
	const references = nodes.map((node) => model.nodes[node]!.reference);
	editRobot((json) => setPartNodes(json, part, [...referencesOf(json.parts?.[part]?.nodes), ...references]));
}

/** Remove nodes from a part's nodes, keeping its references to nodes that aren't in the model */
export function removeFromPart(model: EditorModel, part: string, nodes: readonly number[]): void {
	const removed = refersTo(model, nodes);
	editRobot((json) =>
		setPartNodes(
			json,
			part,
			referencesOf(json.parts?.[part]?.nodes).filter((reference) => !removed(reference)),
		),
	);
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
		updatePart(json, name, ({ nodes: references, exclude, model: file, entry, axis, rest, ratio, unit }) => ({
			nodes: references,
			exclude,
			model: file,
			entry,
			axis,
			rest,
			ratio,
			unit,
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
	const isChanged = refersTo(model, nodes);
	editRobot((json) => {
		const exclude = referencesOf(json.parts?.[part]?.exclude);
		return setPartExclusions(
			json,
			part,
			excluded
				? [...exclude, ...nodes.map((node) => model.nodes[node]!.reference)]
				: exclude.filter((reference) => !isChanged(reference)),
		);
	});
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
	const parts = namedParts(robot.parts);
	const part = claimer === -1 ? undefined : parts[claimer]!.name;
	const exclusion = exclusionOf(claims, nodes);
	const exclusionPart = exclusion && parts[exclusion.part]!.name;
	const claimers = new Set(nodes.map((node) => claims.claimer[node]!));
	const [owner] = claimers;
	// Removing every node of a part would delete it, which its menu in the inspector does
	const removableFrom =
		claimers.size === 1 && owner !== -1 && claims.claimed[owner!]!.length > nodes.length
			? parts[owner!]!.name
			: undefined;
	const addable = parts.filter((other) => other.nodes !== undefined);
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
		...(owner === -1 && claimers.size === 1 && addable.length > 0
			? [
					{
						label: 'Add to part',
						disabled: problem !== undefined,
						items: addable.map((other) => ({
							label: other.name,
							onSelect: () => addToPart(model, other.name, nodes),
						})),
					},
				]
			: []),
		...(removableFrom === undefined
			? []
			: [{ label: `Remove from ${removableFrom}`, onSelect: () => removeFromPart(model, removableFrom, nodes) }]),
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
