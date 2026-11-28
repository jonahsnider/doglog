import { type Matrix4, Vector3 } from 'three';
import { expect, test } from 'vite-plus/test';
import { transformMatrix } from '@/three/poses';
import { placeRobotParts, readRobotConfigs } from '@/three/robot-config';

function project(robot: object) {
	const text = JSON.stringify({ robots: [{ name: 'A', model: 'body.glb', ...robot }] });
	return (path: string) => Promise.resolve(path === 'doglog.jsonc' ? new TextEncoder().encode(text).buffer : undefined);
}

function placed(matrix: Matrix4, point: Vector3): number[] {
	return point
		.clone()
		.applyMatrix4(matrix)
		.toArray()
		.map((axis) => Math.round(axis * 1000) / 1000 + 0);
}

test('parts ride on their parents, placed by poses relative to the parent or where the CAD placed them', async () => {
	const [config] = await readRobotConfigs(
		project({
			mount: { z: 0.05 },
			parts: {
				Wrist: { parent: 'Arm', nodes: [{ path: ['Wrist <1>'] }], origin: { x: 0.6, z: 0.9 } },
				Arm: { nodes: [{ path: ['Arm <1>'] }], origin: { x: 0.1, z: 0.9 } },
			},
		}),
	);
	const { parts } = config!;
	// The wrist's tip, 0.2 m in front of its pivot, in the CAD's coordinates
	const tip = new Vector3(0.8, 0, 0.85);
	const arm = transformMatrix({ x: 0.1, z: 0.9, pitch: -30 });
	expect(placed(placeRobotParts(parts, [undefined, arm])[0]!, tip)).toEqual([0.706, 0, 1.25]);
	const wrist = transformMatrix({ x: 0.5, pitch: -10 });
	expect(placed(placeRobotParts(parts, [wrist, arm])[0]!, tip)).toEqual([0.686, 0, 1.279]);
});

test.each([
	[
		{ Arm: { parent: 'Wrist', model: 'a.glb' }, Wrist: { parent: 'Arm', model: 'b.glb' } },
		'robots.0.parts.Arm.parent in doglog.jsonc: makes a cycle',
	],
	[{ Arm: { parent: 'Elevator', model: 'a.glb' } }, "robots.0.parts.Arm.parent in doglog.jsonc: Elevator isn't"],
	[
		{ Arm: { nodes: [{ path: ['Arm <1>'] }] }, Wrist: { nodes: [{ path: ['Wrist <1>'] }, { path: ['Arm <1>'] }] } },
		'robots.0.parts.Wrist.nodes in doglog.jsonc: claims a node Arm already claims',
	],
	[{ Arm: {} }, 'robots.0.parts.Arm in doglog.jsonc: needs either nodes or a model'],
	[
		{ Arm: { model: 'a.glb', nodes: [{ path: ['Arm <1>'] }] } },
		'robots.0.parts.Arm in doglog.jsonc: needs either nodes or a model',
	],
	[{ '': { model: 'a.glb' } }, 'robots.0.parts'],
])('explains invalid parts: %o', async (parts, message) => {
	await expect(readRobotConfigs(project({ parts }))).rejects.toThrow(message);
});
