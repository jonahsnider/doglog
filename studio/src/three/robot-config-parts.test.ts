import { type Matrix4, Vector3 } from 'three';
import { expect, test } from 'vite-plus/test';
import { transformMatrix } from '@/three/poses';
import { partPoses, placeRobotParts, readRobotConfigs } from '@/three/robot-config';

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

test('parts with an axis turn or slide by their values in their units, from rest and within their limits', async () => {
	const [config] = await readRobotConfigs(
		project({
			parts: {
				Hood: {
					nodes: [{ path: ['Hood <1>'] }],
					origin: { x: 0.1, z: 0.5 },
					axis: 'pitch',
					rest: 10,
					min: 10,
					max: 40,
				},
				// Tilted 30° down toward the front
				Intake: { nodes: [{ path: ['Intake <1>'] }], origin: { x: 0.3, z: 0.2, pitch: 30 }, axis: 'x' },
			},
		}),
	);
	const { parts } = config!;
	const place = (part: string, value: unknown, name: string) => {
		const values = new Map([[part, { value, entry: { name, kind: 'number' as const, metadata: {} } }]]);
		return placeRobotParts(
			parts,
			partPoses(parts, undefined, (each) => values.get(each)),
		);
	};
	// The hood's tip, 0.2 m in front of its pivot
	const hood = (value: unknown, name = '/Hood/AngleDegrees') =>
		placed(place('Hood', value, name)[0]!, new Vector3(0.3, 0, 0.5));
	// Turned 15° past where the CAD placed it, which pitches the front down
	expect(hood(25)).toEqual([0.293, 0, 0.448]);
	// Up to its upper limit, 30° past rest
	expect(hood(50)).toEqual([0.273, 0, 0.4]);
	// Radians without a unit, and 30° as a Rotation2d
	expect(hood(0.5235987756, '/Hood/Angle')).toEqual([0.288, 0, 0.432]);
	expect(hood({ value: Math.PI / 6 }, '/Hood/Rotation')).toEqual([0.288, 0, 0.432]);

	const [, intake] = place('Intake', 10, '/Intake/DeployLengthInches');
	// 0.254 m out along its tilted X axis
	expect(placed(intake!, new Vector3(0.3, 0, 0.2))).toEqual([0.52, 0, 0.073]);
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
	[
		{ Arm: { model: 'a.glb', axis: 'pitch', min: { pitch: 0 } } },
		'robots.0.parts.Arm.min in doglog.jsonc: must be a number on pitch',
	],
	[{ Arm: { model: 'a.glb', max: 1 } }, 'robots.0.parts.Arm.max in doglog.jsonc: must be a transform without an axis'],
	[
		{ Arm: { model: 'a.glb', axis: 'z', unit: 'degrees' } },
		'robots.0.parts.Arm.unit in doglog.jsonc: must be a length on z',
	],
	[{ Arm: { model: 'a.glb', rest: 5 } }, 'robots.0.parts.Arm.rest in doglog.jsonc: needs an axis'],
	[
		{ Arm: { model: 'a.glb', axis: 'yaw', min: -270, max: 100 } },
		'robots.0.parts.Arm.max in doglog.jsonc: must be within 360 of min',
	],
])('explains invalid parts: %o', async (parts, message) => {
	await expect(readRobotConfigs(project({ parts }))).rejects.toThrow(message);
});
