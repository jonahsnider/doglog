// Finds the nodes robot parts claim in a robot's model, and splits them from the body, see `nodes` in `project-schema.ts`
import { Group, type Object3D } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as z from 'zod';
import { idOf, type NodeReference } from '@doglog/dashboards/three/node-tree';

/** A node of a loaded model, by the names and CAD instance IDs its file records */
export type ModelNode = {
	readonly object: Object3D;
	readonly path: readonly string[];
	readonly id: readonly string[] | undefined;
	/** The way down to it, how parts name it */
	readonly reference: NodeReference;
};

const fileNodes = z
	.object({ nodes: z.array(z.object({ name: z.string().optional() }).catch({})).default([]) })
	.catch({ nodes: [] });

/** Keep each node's name as the file writes it, since the loader changes names to be unique and safe for animations */
export function keepNodeNames({ scene, parser }: GLTF): void {
	const { nodes } = fileNodes.parse(parser.json);
	scene.traverse((object) => {
		const index = parser.associations.get(object)?.nodes;
		if (index !== undefined) {
			object.userData['nodeName'] = nodes[index]?.name ?? '';
		}
	});
}

/** Onshape exports record each instance's path of IDs from the root assembly, which stays the same when it's renamed */
function instanceId(object: Object3D): readonly string[] | undefined {
	const extensions: unknown = object.userData['gltfExtensions'];
	if (typeof extensions !== 'object' || extensions === null || !('PTC_onshape_metadata' in extensions)) {
		return undefined;
	}
	const { PTC_onshape_metadata: metadata } = extensions;
	if (typeof metadata !== 'object' || metadata === null || !('id' in metadata) || !Array.isArray(metadata.id)) {
		return undefined;
	}
	return metadata.id.every((part) => typeof part === 'string') ? metadata.id : undefined;
}

/** The nodes of a model with names kept by `keepNodeNames()`, parents before their children */
export function modelNodes(model: Object3D): ModelNode[] {
	const nodes: ModelNode[] = [];
	const visit = (object: Object3D, above: NodeReference, idAbove: readonly string[]) => {
		const name: unknown = object.userData['nodeName'];
		if (typeof name !== 'string') {
			for (const child of object.children) {
				visit(child, above, idAbove);
			}
			return;
		}
		const id = instanceId(object);
		// IDs are paths of instances, so a node's starts with the IDs of the closest node above it that has them
		const reference = [...above, id === undefined ? { name } : { name, id: id.slice(idAbove.length) }];
		nodes.push({ object, path: reference.map((level) => level.name), id, reference });
		for (const child of object.children) {
			visit(child, reference, id ?? idAbove);
		}
	};
	visit(model, [], []);
	return nodes;
}

const sameNames = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((name, index) => name === b[index]);

/**
 * The node a reference names: by its ID when the model records IDs, so renamed nodes still match, and by its path
 * otherwise. `undefined` when it isn't in the model, or its path matches more than one node.
 */
export function findNode<Node extends ModelNode>(nodes: readonly Node[], reference: NodeReference): Node | undefined {
	const path = reference.map(({ name }) => name);
	const id = idOf(reference);
	const recordsIds = id !== undefined && nodes.some((node) => node.id !== undefined);
	const matches = nodes.filter((node) =>
		recordsIds ? node.id !== undefined && sameNames(node.id, id) : sameNames(node.path, path),
	);
	return matches.length === 1 ? matches[0] : undefined;
}

/**
 * Move the nodes each part claims out of the model into a group for the part, keeping where they're drawn, so the
 * model left is the robot's body. Nodes another part claims inside them go to that part, and nodes a part excludes go
 * back to what holds the part: the part claiming a node above it, or the body. Parts without `nodes` get `undefined`,
 * and each node that can't be found is skipped with a warning.
 */
export function splitParts(
	model: Object3D,
	parts: readonly {
		readonly name: string;
		readonly nodes?: readonly NodeReference[] | undefined;
		readonly exclude?: readonly NodeReference[] | undefined;
	}[],
	file: string,
): { groups: (Group | undefined)[]; warnings: string[] } {
	model.updateMatrixWorld(true);
	const nodes = modelNodes(model);
	const warnings: string[] = [];
	const find = (name: string, references: readonly NodeReference[] | undefined) =>
		references?.flatMap((reference) => {
			const object = findNode(nodes, reference)?.object;
			if (object === undefined) {
				warnings.push(`${name}'s node \`${reference.at(-1)!.name}\` isn't in \`${file}\``);
				return [];
			}
			return [object];
		});
	const found = parts.map(({ name, nodes: references }) => find(name, references));
	// Where each excluded node goes, found in the model as the CAD nests it, before anything moves
	const claimers = new Map(found.flatMap((objects, part) => (objects ?? []).map((object) => [object, part] as const)));
	const claimerAbove = (object: Object3D) => {
		for (let current = object.parent; current !== null; current = current.parent) {
			const part = claimers.get(current);
			if (part !== undefined) {
				return { part, object: current };
			}
		}
		return undefined;
	};
	const excluded = parts.flatMap(({ name, exclude }, part) =>
		(find(name, exclude) ?? []).flatMap((object) => {
			const above = claimerAbove(object);
			// Inside another part's node within this part's, it moves with that part already
			if (claimers.has(object) || above?.part !== part) {
				return [];
			}
			return [{ object, to: claimerAbove(above.object)?.part }];
		}),
	);
	// `attach()` keeps where each node is drawn, so a node inside another part's moves to its own part in any order
	const groups = found.map((objects) => {
		if (objects === undefined) {
			return undefined;
		}
		const group = new Group();
		for (const object of objects) {
			group.attach(object);
		}
		return group;
	});
	for (const { object, to } of excluded) {
		(to === undefined ? model : groups[to]!).attach(object);
	}
	return { groups, warnings };
}
