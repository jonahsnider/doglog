// The Robot editor's model: the robot's CAD with its nodes, which parts claim which nodes, and what a click picks
import { Box3, type Matrix4, type Object3D } from 'three';
import { ModelMerger } from '@/three/merge-model';
import { findNode, type ModelNode, modelNodes } from '@/three/model-nodes';
import type { Selection } from '@/robot-editor/editor-state';
import type { NodeReference, PartJson, RobotJson } from '@/three/project-schema';
import { isMesh } from '@/three/robot-loading';

export type EditorNode = ModelNode & {
	readonly name: string;
	readonly parent: number | undefined;
	readonly children: readonly number[];
	/** Has a sibling with the same name, and no ID to tell them apart, so parts can't claim it */
	readonly ambiguous: boolean;
};

export type EditorModel = {
	/** The model as loaded, see `boundsOf()` */
	readonly root: Object3D;
	readonly nodes: readonly EditorNode[];
	/** The nodes at the top of the file */
	readonly roots: readonly number[];
	readonly merger: ModelMerger;
	/** Only one or two nodes hold meshes, ex. after a tool merged them, so there are no nodes to pick parts from */
	readonly flattened: boolean;
};

/** The node index of each node object, and of each mesh in a node, which isn't a node itself */
function nodeLookup(nodes: readonly ModelNode[]): (object: Object3D) => number {
	const indexes = new Map(nodes.map(({ object }, index) => [object, index]));
	return (object) => {
		for (let current: Object3D | null = object; current !== null; current = current.parent) {
			const index = indexes.get(current);
			if (index !== undefined) {
				return index;
			}
		}
		return 0;
	};
}

/** The editor's model of a loaded CAD export, see `keepNodeNames()` */
export function editorModel(model: Object3D): EditorModel {
	model.updateMatrixWorld(true);
	const found = modelNodes(model);
	const nodeOf = nodeLookup(found);
	const parents = found.map(({ object }) => (object.parent === null ? undefined : nodeOf(object.parent)));
	// The model's root isn't a node, so nodes without a node above them are at the top
	const topLevel = new Set(found.flatMap(({ object }, index) => (object.parent === model ? [index] : [])));
	const children = found.map((): number[] => []);
	for (const [index, parent] of parents.entries()) {
		if (!topLevel.has(index) && parent !== undefined) {
			children[parent]!.push(index);
		}
	}
	const roots = [...topLevel];
	const recordsIds = found.some(({ id }) => id !== undefined);
	// oxlint-disable-next-line oxc/no-map-spread -- Each node is made once, when the model loads
	const nodes = found.map((node, index): EditorNode => {
		const parent = topLevel.has(index) ? undefined : parents[index];
		const siblings = parent === undefined ? roots : children[parent]!;
		const name = node.path.at(-1)!;
		return {
			...node,
			name,
			parent,
			children: children[index]!,
			ambiguous: !recordsIds && siblings.some((other) => other !== index && found[other]!.path.at(-1) === name),
		};
	});
	const meshNodes = new Set<number>();
	model.traverse((object) => {
		if (isMesh(object)) {
			meshNodes.add(nodeOf(object));
		}
	});
	return { root: model, nodes, roots, merger: new ModelMerger(model, nodeOf), flattened: meshNodes.size <= 2 };
}

/** How a robot's parts claim the model's nodes */
export type Claims = {
	/** The part each node moves with, by its index, or -1 for the robot's body */
	readonly owner: Int32Array;
	/** The part that claims each node itself, by its index, or -1 */
	readonly claimer: Int32Array;
	/** The nodes each part claims, which can be fewer than it names when some aren't in the model */
	readonly claimed: readonly (readonly number[])[];
	/** The references of each part that aren't in the model */
	readonly missing: readonly (readonly NodeReference[])[];
};

export function claimsOf(model: EditorModel, parts: readonly PartJson[]): Claims {
	const claimer = new Map<number, number>();
	const claimed: number[][] = [];
	const missing: NodeReference[][] = [];
	for (const [part, { nodes }] of parts.entries()) {
		claimed.push([]);
		missing.push([]);
		for (const reference of nodes ?? []) {
			const node = findNode(model.nodes, reference);
			if (node === undefined) {
				missing[part]!.push(reference);
			} else {
				const index = model.nodes.indexOf(node);
				claimer.set(index, part);
				claimed[part]!.push(index);
			}
		}
	}
	// Parents come before their children, see `modelNodes()`
	const owner = new Int32Array(model.nodes.length);
	const claimers = new Int32Array(model.nodes.length).fill(-1);
	for (const [index, { parent }] of model.nodes.entries()) {
		claimers[index] = claimer.get(index) ?? -1;
		owner[index] = claimer.get(index) ?? (parent === undefined ? -1 : owner[parent]!);
	}
	return { owner, claimer: claimers, claimed, missing };
}

/** A reference to a node for a part's `nodes` */
export function referenceOf({ path, id }: EditorNode): NodeReference {
	return id === undefined ? { path: [...path] } : { path: [...path], id: [...id] };
}

/**
 * The nodes a click on a node's surface can pick, from the top down. Nodes that are their parent's only child are
 * skipped, since picking them picks the same surfaces as their parent, ex. a part's mesh inside its occurrence.
 */
function pickChain(model: EditorModel, node: number): number[] {
	const chain: number[] = [];
	for (let current: number | undefined = node; current !== undefined; current = model.nodes[current]!.parent) {
		const { parent } = model.nodes[current]!;
		const siblings = parent === undefined ? model.roots : model.nodes[parent]!.children;
		if (siblings.length > 1) {
			chain.unshift(current);
		}
	}
	return chain.length === 0 ? [node] : chain;
}

/**
 * The node a click on a node's surface picks: the top one, or when a node toward the surface is selected, the next
 * one down from it
 */
export function pickedNode(model: EditorModel, node: number, selection: ReadonlySet<number>): number {
	const chain = pickChain(model, node);
	const selected = chain.findLastIndex((index) => selection.has(index));
	return chain[Math.min(selected + 1, chain.length - 1)]!;
}

/** The bounds of nodes where the CAD placed them, in robot coordinates once `mount` places the model, `undefined` without any */
export function boundsOf(model: EditorModel, nodes: Iterable<number>, mount: Matrix4): Box3 | undefined {
	model.root.matrix.copy(mount);
	model.root.matrixAutoUpdate = false;
	model.root.updateMatrixWorld(true);
	const bounds = new Box3();
	for (const node of nodes) {
		bounds.union(new Box3().setFromObject(model.nodes[node]!.object));
	}
	return bounds.isEmpty() ? undefined : bounds;
}

const boundsCache = new WeakMap<EditorModel, { mount: string; bounds: readonly Box3[] }>();

/**
 * Each node's bounds where the CAD placed it, by its index, in robot coordinates once `mount` places the model, the
 * same as `boundsOf()` gives for one node. Kept for the last mount, since every node is measured at once.
 */
export function nodeBounds(model: EditorModel, mount: Matrix4): readonly Box3[] {
	const key = mount.elements.join(',');
	const cached = boundsCache.get(model);
	if (cached?.mount === key) {
		return cached.bounds;
	}
	model.root.matrix.copy(mount);
	model.root.matrixAutoUpdate = false;
	model.root.updateMatrixWorld(true);
	const indexes = new Map(model.nodes.map(({ object }, index) => [object, index]));
	const bounds = model.nodes.map(() => new Box3());
	model.root.traverse((object) => {
		if (!isMesh(object)) {
			return;
		}
		for (let current: Object3D | null = object; current !== null; current = current.parent) {
			const index = indexes.get(current);
			if (index !== undefined) {
				bounds[index]!.union(new Box3().setFromObject(object));
				return;
			}
		}
	});
	// Children come after their parents, see `modelNodes()`
	for (let index = model.nodes.length - 1; index >= 0; index--) {
		const { parent } = model.nodes[index]!;
		if (parent !== undefined) {
			bounds[parent]!.union(bounds[index]!);
		}
	}
	boundsCache.set(model, { mount: key, bounds });
	return bounds;
}

/** The part the selection is, picked in the inspector, or whose nodes are all selected */
export function selectedPart(
	robot: RobotJson,
	claims: Claims | undefined,
	{ nodes, part }: Selection,
): number | undefined {
	if (part !== undefined) {
		const index = Object.keys(robot.parts ?? {}).indexOf(part);
		return index === -1 ? undefined : index;
	}
	const index =
		nodes.length === 0
			? -1
			: (claims?.claimed.findIndex((claimed) => nodes.every((node) => claimed.includes(node))) ?? -1);
	return index === -1 ? undefined : index;
}

/**
 * The nodes a box on screen holds whole, at the level a click would select with `selection` selected, see
 * `pickedNode()`. `holds` is given each mesh's bounds once `mount` places the model.
 */
export function nodesInBox(
	model: EditorModel,
	mount: Matrix4,
	holds: (bounds: Box3) => boolean,
	selection: ReadonlySet<number>,
): number[] {
	model.root.matrix.copy(mount);
	model.root.matrixAutoUpdate = false;
	model.root.updateMatrixWorld(true);
	const nodeOf = nodeLookup(model.nodes);
	const whole = new Map<number, boolean>();
	model.root.traverse((object) => {
		if (isMesh(object)) {
			const picked = pickedNode(model, nodeOf(object), selection);
			whole.set(picked, whole.get(picked) !== false && holds(new Box3().setFromObject(object)));
		}
	});
	return [...whole].flatMap(([node, inside]) => (inside ? [node] : []));
}
