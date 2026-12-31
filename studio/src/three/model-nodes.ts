// Finds the nodes robot parts claim in a robot's model, and splits them from the body, see `nodes` in `project-schema.ts`
import { Group, type Object3D } from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as z from 'zod';
import { idOf, type NodeReference } from '@doglog/dashboards/three/node-tree';

/** A node of a model, by the names and CAD instance IDs its file records */
export type FileNode = {
	readonly path: readonly string[];
	readonly id: readonly string[] | undefined;
	/** The closest node above it */
	readonly above: FileNode | undefined;
};

/** A node of a loaded model */
export type ModelNode = FileNode & {
	readonly object: Object3D;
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
function instanceId(extensions: unknown): readonly string[] | undefined {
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
	const visit = (object: Object3D, above: ModelNode | undefined, idAbove: readonly string[]) => {
		const name: unknown = object.userData['nodeName'];
		if (typeof name !== 'string') {
			for (const child of object.children) {
				visit(child, above, idAbove);
			}
			return;
		}
		const id = instanceId(object.userData['gltfExtensions']);
		// IDs are paths of instances, so a node's starts with the IDs of the closest node above it that has them
		const reference = [
			...(above?.reference ?? []),
			id === undefined ? { name } : { name, id: id.slice(idAbove.length) },
		];
		const node = { object, path: reference.map((level) => level.name), id, above, reference };
		nodes.push(node);
		for (const child of object.children) {
			visit(child, node, id ?? idAbove);
		}
	};
	visit(model, undefined, []);
	return nodes;
}

const glbSchema = z.object({
	scene: z.int().default(0),
	scenes: z.array(z.object({ nodes: z.array(z.int()).default([]) })),
	nodes: z
		.array(
			z.object({
				name: z.string().default(''),
				children: z.array(z.int()).default([]),
				extensions: z.unknown().optional(),
			}),
		)
		.default([]),
});

/**
 * The nodes of a binary glTF file by their indexes in it, without loading the model. `undefined` for any other file.
 */
export function glbNodes(contents: ArrayBuffer): (FileNode & { readonly index: number })[] | undefined {
	const view = new DataView(contents);
	// "glTF", version 2, then a chunk of "JSON"
	if (
		contents.byteLength < 20 ||
		view.getUint32(0, true) !== 0x46_54_6c_67 ||
		view.getUint32(4, true) !== 2 ||
		view.getUint32(16, true) !== 0x4e_4f_53_4a ||
		20 + view.getUint32(12, true) > contents.byteLength
	) {
		return undefined;
	}
	let json: unknown;
	try {
		json = JSON.parse(new TextDecoder().decode(new Uint8Array(contents, 20, view.getUint32(12, true))));
	} catch {
		return undefined;
	}
	const file = glbSchema.safeParse(json).data;
	if (file === undefined) {
		return undefined;
	}
	const found: (FileNode & { readonly index: number })[] = [];
	const visited = new Set<number>();
	const visit = (index: number, above: FileNode | undefined) => {
		const node = file.nodes[index];
		if (node === undefined || visited.has(index)) {
			return;
		}
		visited.add(index);
		const next = { index, path: [...(above?.path ?? []), node.name], id: instanceId(node.extensions), above };
		found.push(next);
		for (const child of node.children) {
			visit(child, next);
		}
	};
	for (const index of file.scenes[file.scene]?.nodes ?? []) {
		visit(index, undefined);
	}
	return found;
}

const sameNames = (a: readonly string[], b: readonly string[]) =>
	a.length === b.length && a.every((name, index) => name === b[index]);

/**
 * The node a reference names: by its ID when the model records IDs, so renamed nodes still match, and by its path
 * otherwise. `undefined` when it isn't in the model, or its path matches more than one node.
 */
export function findNode<Node extends FileNode>(nodes: readonly Node[], reference: NodeReference): Node | undefined {
	const path = reference.map(({ name }) => name);
	const id = idOf(reference);
	const recordsIds = id !== undefined && nodes.some((node) => node.id !== undefined);
	const matches = nodes.filter((node) =>
		recordsIds ? node.id !== undefined && sameNames(node.id, id) : sameNames(node.path, path),
	);
	return matches.length === 1 ? matches[0] : undefined;
}

type ClaimingPart = {
	readonly name: string;
	readonly nodes?: readonly NodeReference[] | undefined;
	readonly exclude?: readonly NodeReference[] | undefined;
};

/**
 * Which nodes to take out of the body for each part, by the part's index, then the nodes parts exclude, which go to what
 * holds the part: the part claiming a node above it, or the body, which is `undefined`. Nodes another part claims inside
 * a part's go to that part. Each node that can't be found is skipped with a warning.
 */
export function claimNodes<Node extends FileNode>(
	nodes: readonly Node[],
	parts: readonly ClaimingPart[],
	file: string,
): { moves: { node: Node; part: number | undefined }[]; warnings: string[] } {
	const warnings: string[] = [];
	const find = (name: string, references: readonly NodeReference[] | undefined) =>
		(references ?? []).flatMap((reference) => {
			const node = findNode(nodes, reference);
			if (node === undefined) {
				warnings.push(`${name}'s node \`${reference.at(-1)!.name}\` isn't in \`${file}\``);
				return [];
			}
			return [node];
		});
	const claimed = parts.flatMap(({ name, nodes: references }, part) =>
		find(name, references).map((node) => ({ node, part })),
	);
	const claimers = new Map<FileNode, number>(claimed.map(({ node, part }) => [node, part]));
	const claimerAbove = (node: FileNode) => {
		for (let current = node.above; current !== undefined; current = current.above) {
			const part = claimers.get(current);
			if (part !== undefined) {
				return { part, node: current };
			}
		}
		return undefined;
	};
	const excluded = parts.flatMap(({ name, exclude }, part) =>
		find(name, exclude).flatMap((node) => {
			const above = claimerAbove(node);
			// Inside another part's node within this part's, it moves with that part already
			if (claimers.has(node) || above?.part !== part) {
				return [];
			}
			return [{ node, part: claimerAbove(above.node)?.part }];
		}),
	);
	return { moves: [...claimed, ...excluded], warnings };
}

/**
 * Move the nodes each part claims out of the model into a group for the part, keeping where they're drawn, so the
 * model left is the robot's body, see `claimNodes()`. Parts without `nodes` get `undefined`.
 */
export function splitParts(
	model: Object3D,
	parts: readonly ClaimingPart[],
	file: string,
): { groups: (Group | undefined)[]; warnings: string[] } {
	model.updateMatrixWorld(true);
	const { moves, warnings } = claimNodes(modelNodes(model), parts, file);
	const groups = parts.map(({ nodes }) => (nodes === undefined ? undefined : new Group()));
	// `attach()` keeps where each node is drawn, so a node inside another part's moves to its own part in any order
	for (const { node, part } of moves) {
		(part === undefined ? model : groups[part]!).attach(node.object);
	}
	return { groups, warnings };
}
