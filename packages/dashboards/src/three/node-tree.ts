// How robot parts name nodes of the robot's model: as a tree of the ways down from the model's root to them, see `nodes`
// in `project-schema.ts`
import * as z from 'zod';

export type NodeTreeJson = {
	name: string;
	id?: string[] | undefined;
	nodes?: NodeTreeJson | undefined;
}[];

export const nodeTree: z.ZodType<NodeTreeJson, NodeTreeJson> = z
	.array(
		z.strictObject({
			name: z.string().describe('The name of the node, as the file writes it'),
			id: z
				.array(z.string())
				.min(1)
				.optional()
				.describe(
					"The CAD instance IDs the file records for this node that the node above it in the file doesn't have. Nodes are found by their IDs when the model records them, so renamed nodes still match.",
				),
			get nodes() {
				return nodeTree
					.optional()
					.describe('Nodes inside this one. Without them, the part claims this node, with everything inside it.');
			},
		}),
	)
	.min(1)
	.describe("Nodes of the robot's model, as a tree from the model's root down to them");

/** A step down a model to one of its nodes: a node's name, and the CAD instance IDs it adds to the nodes above it */
type NodeLevel = { readonly name: string; readonly id?: readonly string[] | undefined };

/** A node of a model, by the way down to it from the model's root */
export type NodeReference = readonly NodeLevel[];

/** A reference's whole path of CAD instance IDs, `undefined` when the node it names has none */
export function idOf(reference: NodeReference): readonly string[] | undefined {
	return reference.at(-1)?.id === undefined ? undefined : reference.flatMap(({ id }) => id ?? []);
}

/** The nodes a tree claims, the ends of its branches */
export function referencesOf(tree: NodeTreeJson | undefined, above: NodeReference = []): NodeReference[] {
	return (tree ?? []).flatMap(({ name, id, nodes }) => {
		const reference = [...above, id === undefined ? { name } : { name, id }];
		return nodes === undefined ? [reference] : referencesOf(nodes, reference);
	});
}

type Branch = { name: string; id: readonly string[] | undefined; claimed: boolean; children: Map<string, Branch> };

function treeOf(branches: Map<string, Branch>): NodeTreeJson {
	return [...branches.values()].map(({ name, id, claimed, children }) => {
		const entry: NodeTreeJson[number] = { name };
		if (id !== undefined) {
			entry.id = [...id];
		}
		if (!claimed) {
			entry.nodes = treeOf(children);
		}
		return entry;
	});
}

/** The tree that claims nodes, in the order they're given. Nodes inside another one are left out, since it moves them. */
export function nodeTreeOf(references: readonly NodeReference[]): NodeTreeJson {
	const root = new Map<string, Branch>();
	for (const reference of references) {
		let branches = root;
		let branch: Branch | undefined;
		for (const { name, id } of reference) {
			const key = JSON.stringify([name, id ?? null]);
			branch = branches.get(key) ?? { name, id, claimed: false, children: new Map() };
			branches.set(key, branch);
			if (branch.claimed) {
				break;
			}
			branches = branch.children;
		}
		if (branch !== undefined) {
			branch.claimed = true;
		}
	}
	return treeOf(root);
}
