// The Robot editor's model: the robot's CAD with its nodes, which parts claim which nodes, and what a click picks
import { Box3, type Matrix4, type Mesh, type Object3D } from 'three';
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

/** The nodes of a loaded CAD export, see `keepNodeNames()`, and the node index of each object in it */
export function editorNodes(model: Object3D) {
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
	return { nodes, roots, nodeOf };
}

/** The editor's model of a loaded CAD export, see `keepNodeNames()` */
export function editorModel(model: Object3D): EditorModel {
	model.updateMatrixWorld(true);
	const { nodes, roots, nodeOf } = editorNodes(model);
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
	/** The part each node is inside the claimed nodes of, or -1, which it moves with unless it's excluded */
	readonly within: Int32Array;
	/** The part excluding each node, when the exclusion moves it, or -1 */
	readonly excluder: Int32Array;
	/** The nodes each part excludes, which move with what holds the part instead, see `exclude` */
	readonly excluded: readonly (readonly number[])[];
	/** The references of each part that aren't in the model, in its `nodes` or `exclude` */
	readonly missing: readonly (readonly NodeReference[])[];
};

export function claimsOf(model: Pick<EditorModel, 'nodes'>, parts: readonly PartJson[]): Claims {
	const claimer = new Map<number, number>();
	const excluder = new Map<number, number>();
	const claimed: number[][] = [];
	const excluded: number[][] = [];
	const missing: NodeReference[][] = [];
	const find = (references: readonly NodeReference[] | undefined, part: number, found: (index: number) => void) => {
		for (const reference of references ?? []) {
			const node = findNode(model.nodes, reference);
			if (node === undefined) {
				missing[part]!.push(reference);
			} else {
				found(model.nodes.indexOf(node));
			}
		}
	};
	for (const [part, { nodes, exclude }] of parts.entries()) {
		claimed.push([]);
		excluded.push([]);
		missing.push([]);
		find(nodes, part, (index) => {
			claimer.set(index, part);
			claimed[part]!.push(index);
		});
		find(exclude, part, (index) => {
			excluder.set(index, part);
			excluded[part]!.push(index);
		});
	}
	// Parents come before their children, see `modelNodes()`
	const owner = new Int32Array(model.nodes.length);
	const claimers = new Int32Array(model.nodes.length).fill(-1);
	const within = new Int32Array(model.nodes.length);
	const excluders = new Int32Array(model.nodes.length).fill(-1);
	/** The part claiming a node above the claimed node each node is inside of, which an excluded node moves with, see `splitParts()` */
	const holder = new Int32Array(model.nodes.length).fill(-1);
	for (const [index, { parent }] of model.nodes.entries()) {
		const part = claimer.get(index);
		claimers[index] = part ?? -1;
		within[index] = part ?? (parent === undefined ? -1 : within[parent]!);
		if (parent !== undefined) {
			holder[index] = part === undefined ? holder[parent]! : within[parent]!;
		}
		const inherited = parent === undefined ? -1 : owner[parent]!;
		// Excluding a node only matters while it would move with the part excluding it, see `splitParts()`
		const excluding = part === undefined && excluder.get(index) === within[index];
		excluders[index] = excluding ? within[index] : -1;
		owner[index] = part ?? (excluding ? holder[index]! : inherited);
	}
	return { owner, claimer: claimers, within, excluder: excluders, claimed, excluded, missing };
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
 * The largest nodes a box on screen selects, at any depth: each node whose parts it all selects, unless it selects all
 * of its parent's too. A part, a node holding meshes, is selected when `selects` picks all its meshes, or any of them
 * when `crossing`, since CAD exports a mesh per face. `selects` is given each mesh once `mount` places the model, see
 * `holds()` and `touches()`.
 */
export function nodesInBox(
	model: Pick<EditorModel, 'root' | 'nodes'>,
	mount: Matrix4,
	selects: (mesh: Mesh) => boolean,
	crossing: boolean,
): number[] {
	model.root.matrix.copy(mount);
	model.root.matrixAutoUpdate = false;
	model.root.updateMatrixWorld(true);
	const nodeOf = nodeLookup(model.nodes);
	const parts = new Map<number, boolean>();
	model.root.traverse((object) => {
		if (isMesh(object)) {
			const node = nodeOf(object);
			const selected = parts.get(node);
			// Each mesh is only tested while it can change its part's result
			if (selected === undefined || selected !== crossing) {
				parts.set(node, selects(object));
			}
		}
	});
	// Whether all the parts in each node are selected, left out for nodes without parts
	const inside: boolean[] = [];
	for (const [part, selected] of parts) {
		for (let node: number | undefined = part; node !== undefined; node = model.nodes[node]!.parent) {
			inside[node] = inside[node] !== false && selected;
		}
	}
	return model.nodes.flatMap(({ parent }, node) =>
		inside[node] === true && (parent === undefined || inside[parent] !== true) ? [node] : [],
	);
}
