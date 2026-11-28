import { parse } from 'jsonc-parser';
import { expect, test } from 'vite-plus/test';
import * as z from 'zod';
import { editConfig } from '@/robot-editor/config-edits';
import type { RobotJson } from '@/three/project-schema';

const text = `{
	// The competition robot
	"robots": [
		{
			"name": "Comp",
			"model": "robot.glb",
			"parts": [
				{ "name": "Arm", "nodes": [{ "path": ["Arm <1>"] }] }, // Pivots at the shoulder
				{ "name": "Wrist", "nodes": [{ "path": ["Arm <1>", "Wrist <1>"] }], "parent": "Arm" },
				{ "name": "Intake", "nodes": [{ "path": ["Intake <1>"] }] },
			],
			// Named by the electrical team
			"devices": { "rio": { "TalonFX-11": "Arm" } },
		},
		{ "name": "Practice" },
	],
}
`;

const robots = (source: string): RobotJson[] =>
	z.object({ robots: z.array(z.custom<RobotJson>()) }).parse(parse(source)).robots;
const comp = robots(text)[0]!;
const practice = robots(text)[1]!;
const [arm, wrist, intake] = comp.parts!;
const original = [
	{ key: 'comp', json: comp },
	{ key: 'practice', json: practice },
];

test('changes only the values that changed, keeping comments around them', () => {
	const moved = { ...comp, parts: [arm!, { ...wrist!, origin: { x: 0.25 } }, intake!] };
	const edited = editConfig(text, original, [
		{ key: 'comp', json: moved },
		{ key: 'practice', json: practice },
	]);
	expect(robots(edited)).toEqual([moved, practice]);
	for (const comment of ['// The competition robot', '// Pivots at the shoulder', '// Named by the electrical team']) {
		expect(edited).toContain(comment);
	}
	expect(edited).toContain('"devices": { "rio": { "TalonFX-11": "Arm" } },');
});

test('removes a part from the middle without rewriting the parts after it', () => {
	const edited = editConfig(text, original, [
		{ key: 'comp', json: { ...comp, parts: [arm!, intake!] } },
		{ key: 'practice', json: practice },
	]);
	expect(robots(edited)[0]!.parts!.map(({ name }) => name)).toEqual(['Arm', 'Intake']);
	expect(edited).toContain(
		'\t\t\t\t{ "name": "Arm", "nodes": [{ "path": ["Arm <1>"] }] }, // Pivots at the shoulder\n\t\t\t\t{ "name": "Intake", "nodes": [{ "path": ["Intake <1>"] }] },\n\t\t\t],',
	);
});

test('deletes and adds robots, keeping the robot left in its place', () => {
	const added: RobotJson = { name: 'Off-season', model: 'offseason.glb' };
	const edited = editConfig(text, original, [
		{ key: 'practice', json: { ...practice, model: 'practice.glb' } },
		{ key: 'new', json: added },
	]);
	expect(robots(edited)).toEqual([{ ...practice, model: 'practice.glb' }, added]);
	expect(edited).toContain('// The competition robot\n\t"robots": [\n\t\t{\n\t\t\t"name": "Practice",');
	expect(edited).not.toContain('// Named by the electrical team');
});

test('indents what it adds like the file', () => {
	const spaces = '{\n  "robots": [\n    { "name": "Comp" }\n  ]\n}\n';
	const edited = editConfig(
		spaces,
		[{ key: 'comp', json: { name: 'Comp' } }],
		[{ key: 'comp', json: { name: 'Comp', mount: { yaw: 180 } } }],
	);
	expect(edited).toBe(
		'{\n  "robots": [\n    {\n      "name": "Comp",\n      "mount": {\n        "yaw": 180\n      }\n    }\n  ]\n}\n',
	);
});

test('removes the last part with the comma before it', () => {
	const strict =
		'{\n\t"robots": [\n\t\t{ "name": "Comp", "parts": [{ "name": "Arm" }, { "name": "Intake" }] }\n\t]\n}\n';
	const robot = robots(strict)[0]!;
	const edited = editConfig(
		strict,
		[{ key: 'comp', json: robot }],
		[{ key: 'comp', json: { ...robot, parts: [robot.parts![0]!] } }],
	);
	expect(edited).toBe('{\n\t"robots": [\n\t\t{ "name": "Comp", "parts": [{ "name": "Arm" }] }\n\t]\n}\n');
});

test('adds a part after the last one without reformatting it, keeping its comment with it', () => {
	const commented = text.replace('"Intake <1>"] }] },', '"Intake <1>"] }] }, // Deploys');
	const hopper = { name: 'Hopper', nodes: [{ path: ['Hopper <1>'] }] };
	const edited = editConfig(
		commented,
		[{ key: 'comp', json: comp }],
		[{ key: 'comp', json: { ...comp, parts: [arm!, wrist!, intake!, hopper] } }],
	);
	expect(robots(edited)[0]!.parts).toEqual([arm, wrist, intake, hopper]);
	expect(edited).toContain(
		'\t\t\t\t{ "name": "Intake", "nodes": [{ "path": ["Intake <1>"] }] }, // Deploys\n\t\t\t\t{\n\t\t\t\t\t"name": "Hopper",',
	);
});
