import { Group, type Object3D, Vector3 } from 'three';
import { expect, test } from 'vite-plus/test';
import { claimsOf, editorNodes } from '@/robot-editor/editor-model';
import { findNode, modelNodes, splitParts } from '@/three/model-nodes';
import { nodeTreeOf, referencesOf } from '@doglog/dashboards/three/node-tree';

/** A node as `keepNodeNames()` leaves it, with an Onshape instance ID path when `id` is given */
function node(name: string, id: string[] | undefined, x: number, children: Object3D[] = []): Object3D {
	const object = new Group();
	object.userData['nodeName'] = name;
	if (id !== undefined) {
		object.userData['gltfExtensions'] = { PTC_onshape_metadata: { entity_type: 'Instance', id } };
	}
	object.position.x = x;
	object.add(...children);
	return object;
}

const robot = { name: 'Robot' };

const names = (objects: readonly Object3D[]) => objects.map((object) => String(object.userData['nodeName']));

test('moves claimed nodes into their parts, found by ID first, with deeper claims winning', () => {
	const wrist = node('Wrist <1>', ['a', 'w'], 0.25);
	const model = new Group().add(
		node('Robot', undefined, 0, [
			node('Arm <1>', ['a'], 1, [wrist, node('Arm Tube <1>', ['a', 't'], 0)]),
			// Renamed since the config was written
			node('Intake V2 <1>', ['i'], 2),
			node('Bolt <1>', ['b1'], 3),
			node('Bolt <1>', ['b2'], 4),
		]),
	);
	const { groups, warnings } = splitParts(
		model,
		[
			{ name: 'Body' },
			{ name: 'Arm', nodes: [[robot, { name: 'Arm <1>', id: ['a'] }]] },
			{ name: 'Wrist', nodes: [[robot, { name: 'Arm <1>', id: ['a'] }, { name: 'Wrist <1>', id: ['w'] }]] },
			{ name: 'Intake', nodes: [[robot, { name: 'Intake <1>', id: ['i'] }]] },
			{
				name: 'Hardware',
				nodes: [
					[robot, { name: 'Bolt <1>' }],
					[robot, { name: 'Climber <1>', id: ['c'] }],
				],
			},
		],
		'cad/robot.glb',
	);

	expect(groups[0]).toBeUndefined();
	expect(names(groups[1]!.children)).toEqual(['Arm <1>']);
	expect(names(groups[1]!.children[0]!.children)).toEqual(['Arm Tube <1>']);
	expect(names(groups[2]!.children)).toEqual(['Wrist <1>']);
	expect(names(groups[3]!.children)).toEqual(['Intake V2 <1>']);
	expect(groups[4]!.children).toEqual([]);
	expect(names(model.children[0]!.children)).toEqual(['Bolt <1>', 'Bolt <1>']);
	// Nodes are drawn where they were
	expect(wrist.getWorldPosition(new Vector3()).x).toBeCloseTo(1.25);
	expect(warnings).toEqual([
		"Hardware's node `Bolt <1>` isn't in `cad/robot.glb`",
		"Hardware's node `Climber <1>` isn't in `cad/robot.glb`",
	]);
});

/** Intake claims a roller and excludes its deploy plates, and Arm holds a wrist that excludes its camera */
const scene = () =>
	new Group().add(
		node('Robot', undefined, 0, [
			node('Intake <1>', undefined, 1, [
				node('Roller <1>', undefined, 0, [node('Belt <1>', undefined, 0)]),
				node('Deploy <1>', undefined, 0, [node('Plate <1>', undefined, 0)]),
			]),
			node('Arm <1>', undefined, 2, [
				node('Wrist <1>', undefined, 0.5, [node('Camera <1>', undefined, 0.25)]),
				node('Bracket <1>', undefined, 0),
			]),
		]),
	);
const path = (...nodes: string[]) => ['Robot', ...nodes].map((name) => ({ name }));

test('moves excluded nodes to what holds the part, unless another part inside it claims them', () => {
	const parts = [
		{
			name: 'Intake',
			nodes: [path('Intake <1>')],
			exclude: [path('Intake <1>', 'Deploy <1>'), path('Intake <1>', 'Roller <1>', 'Belt <1>')],
		},
		{ name: 'Roller', nodes: [path('Intake <1>', 'Roller <1>')], exclude: [] },
		{ name: 'Arm', nodes: [path('Arm <1>')], exclude: [] },
		{ name: 'Wrist', nodes: [path('Arm <1>', 'Wrist <1>')], exclude: [path('Arm <1>', 'Wrist <1>', 'Camera <1>')] },
	];
	const model = scene();
	const { groups, warnings } = splitParts(model, parts, 'cad/robot.glb');
	const [intake, roller, arm, wrist] = groups;
	expect(names(intake!.children[0]!.children)).toEqual([]);
	// Belt is inside Roller's node, so Intake excluding it doesn't matter
	expect(names(roller!.children[0]!.children)).toEqual(['Belt <1>']);
	expect(names(arm!.children)).toEqual(['Arm <1>', 'Camera <1>']);
	expect(names(arm!.children[0]!.children)).toEqual(['Bracket <1>']);
	expect(names(wrist!.children[0]!.children)).toEqual([]);
	expect(names(model.children)).toEqual(['Robot', 'Deploy <1>']);
	expect(names(model.children[1]!.children)).toEqual(['Plate <1>']);
	expect(arm!.children[1]!.getWorldPosition(new Vector3()).x).toBeCloseTo(2.75);
	expect(warnings).toEqual([]);

	// The editor finds the same parts for each node
	const editor = editorNodes(scene());
	const claims = claimsOf(
		editor,
		parts.map(({ nodes, exclude }) => ({ nodes: nodeTreeOf(nodes), exclude: nodeTreeOf(exclude) })),
	);
	const ownerOf = (name: string) => claims.owner[editor.nodes.findIndex((each) => each.name === name)];
	expect(
		['Deploy <1>', 'Plate <1>', 'Belt <1>', 'Camera <1>', 'Bracket <1>', 'Intake <1>'].map((name) => ownerOf(name)),
	).toEqual([-1, -1, 1, 2, 2, 0]);
});

test('writes the nodes parts claim as a tree, each with the IDs it adds, that finds them again', () => {
	const model = new Group().add(
		node('Robot', undefined, 0, [
			node('Arm <1>', ['a'], 0, [node('Wrist <1>', ['a', 's', 'w'], 0), node('Arm Tube <1>', ['a', 't'], 0)]),
			node('Bolt <1>', undefined, 0),
		]),
	);
	const nodes = modelNodes(model);
	const named = (name: string) => nodes.find((each) => each.path.at(-1) === name)!;
	const claimed = ['Wrist <1>', 'Bolt <1>', 'Arm Tube <1>'].map((name) => named(name));
	const tree = nodeTreeOf(claimed.map(({ reference }) => reference));
	expect(tree).toEqual([
		{
			name: 'Robot',
			nodes: [
				{
					name: 'Arm <1>',
					id: ['a'],
					nodes: [
						{ name: 'Wrist <1>', id: ['s', 'w'] },
						{ name: 'Arm Tube <1>', id: ['t'] },
					],
				},
				{ name: 'Bolt <1>' },
			],
		},
	]);
	expect(referencesOf(tree).map((reference) => findNode(nodes, reference))).toEqual([
		named('Wrist <1>'),
		named('Arm Tube <1>'),
		named('Bolt <1>'),
	]);
	// A node claimed with one inside it moves it, so it's all that's written
	expect(nodeTreeOf([named('Wrist <1>').reference, named('Arm <1>').reference])).toEqual([
		{ name: 'Robot', nodes: [{ name: 'Arm <1>', id: ['a'] }] },
	]);
});
