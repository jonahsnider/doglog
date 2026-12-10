import { parse } from 'jsonc-parser';
import { expect, test } from 'vite-plus/test';
import * as z from 'zod';
import { editConfig } from '@/robot-editor/config-edits';
import { renamePart } from '@/robot-editor/part-edits';
import type { RobotJson } from '@doglog/dashboards/three/project-schema';

const text = `{
	// The competition robot
	"robots": [
		{
			"name": "Comp",
			"model": "robot.glb",
			"parts": {
				"Arm": { "nodes": [{ "name": "Arm <1>" }] }, // Pivots at the shoulder
				"Wrist": { "nodes": [{ "name": "Arm <1>", "nodes": [{ "name": "Wrist <1>" }] }], "parent": "Arm" },
				"Intake": { "nodes": [{ "name": "Intake <1>" }] },
			},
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
const { Arm: arm, Wrist: wrist, Intake: intake } = comp.parts!;
const original = [
	{ key: 'comp', json: comp },
	{ key: 'practice', json: practice },
];

test('changes only the values that changed, keeping comments around them', async () => {
	const moved = { ...comp, parts: { ...comp.parts, Wrist: { ...wrist!, origin: { x: 0.25 } } } };
	const edited = await editConfig(
		text,
		original,
		[
			{ key: 'comp', json: moved },
			{ key: 'practice', json: practice },
		],
		'doglog.jsonc',
	);
	expect(robots(edited)).toEqual([moved, practice]);
	for (const comment of ['// The competition robot', '// Pivots at the shoulder', '// Named by the electrical team']) {
		expect(edited).toContain(comment);
	}
	expect(edited).toContain('"devices": { "rio": { "TalonFX-11": "Arm" } },');
});

test('removes a part from the middle without rewriting the parts after it', async () => {
	const edited = await editConfig(
		text,
		original,
		[
			{ key: 'comp', json: { ...comp, parts: { Arm: arm!, Intake: intake! } } },
			{ key: 'practice', json: practice },
		],
		'doglog.jsonc',
	);
	expect(Object.keys(robots(edited)[0]!.parts!)).toEqual(['Arm', 'Intake']);
	expect(edited).toContain(
		'\t\t\t\t"Arm": { "nodes": [{ "name": "Arm <1>" }] }, // Pivots at the shoulder\n\t\t\t\t"Intake": { "nodes": [{ "name": "Intake <1>" }] },\n\t\t\t},',
	);
});

test('renames a part in place, keeping its comment and the parts riding on it', async () => {
	const renamed = renamePart(comp, 'Arm', 'Shoulder');
	const edited = await editConfig(
		text,
		original,
		[
			{ key: 'comp', json: renamed },
			{ key: 'practice', json: practice },
		],
		'doglog.jsonc',
	);
	expect(robots(edited)).toEqual([renamed, practice]);
	expect(edited).toContain(
		'\t\t\t\t"Shoulder": { "nodes": [{ "name": "Arm <1>" }] }, // Pivots at the shoulder\n\t\t\t\t"Wrist": { "nodes": [{ "name": "Arm <1>", "nodes": [{ "name": "Wrist <1>" }] }], "parent": "Shoulder" },',
	);
});

test('deletes and adds robots, keeping the robot left in its place', async () => {
	const added: RobotJson = { name: 'Off-season', model: 'offseason.glb' };
	const edited = await editConfig(
		text,
		original,
		[
			{ key: 'practice', json: { ...practice, model: 'practice.glb' } },
			{ key: 'new', json: added },
		],
		'doglog.jsonc',
	);
	expect(robots(edited)).toEqual([{ ...practice, model: 'practice.glb' }, added]);
	expect(edited).toContain('// The competition robot\n\t"robots": [\n\t\t{\n\t\t\t"name": "Practice",');
	expect(edited).not.toContain('// Named by the electrical team');
});

test('formats what it adds like Prettier, indented like the file, with a node on each line', async () => {
	const spaces = '{\n  "robots": [\n    {\n      "name": "Comp"\n    }\n  ]\n}\n';
	const leaves = [
		{ name: 'Roller <1>', id: ['r'] },
		{ name: 'Plate <1>', id: ['p'] },
	];
	const parts = { Intake: { nodes: [{ name: 'Intake <1>', id: ['i'], nodes: leaves }] } };
	const write = (file: 'doglog.jsonc' | 'doglog.json') =>
		editConfig(
			spaces,
			[{ key: 'comp', json: { name: 'Comp' } }],
			[{ key: 'comp', json: { name: 'Comp', parts } }],
			file,
		);
	expect(await write('doglog.json')).toBe(`{
  "robots": [
    {
      "name": "Comp",
      "parts": {
        "Intake": {
          "nodes": [
            {
              "name": "Intake <1>",
              "id": ["i"],
              "nodes": [
                { "name": "Roller <1>", "id": ["r"] },
                { "name": "Plate <1>", "id": ["p"] }
              ]
            }
          ]
        }
      }
    }
  ]
}
`);
	// JSONC can have trailing commas, and the values written get them
	expect(await write('doglog.jsonc')).toContain(`      "parts": {
        "Intake": {
          "nodes": [
            {
              "name": "Intake <1>",
              "id": ["i"],
              "nodes": [
                { "name": "Roller <1>", "id": ["r"] },
                { "name": "Plate <1>", "id": ["p"] },
              ],
            },
          ],
        },
      }
`);
});

test('removes the last part with the comma before it', async () => {
	const strict = '{\n\t"robots": [\n\t\t{ "name": "Comp", "parts": { "Arm": {}, "Intake": {} } }\n\t]\n}\n';
	const robot = robots(strict)[0]!;
	const edited = await editConfig(
		strict,
		[{ key: 'comp', json: robot }],
		[{ key: 'comp', json: { ...robot, parts: { Arm: {} } } }],
		'doglog.json',
	);
	expect(edited).toBe('{\n\t"robots": [\n\t\t{ "name": "Comp", "parts": { "Arm": {} } }\n\t]\n}\n');
});

test('adds a part after the last one without reformatting it, keeping its comment with it', async () => {
	const commented = text.replace('"Intake <1>" }] },', '"Intake <1>" }] }, // Deploys');
	const parts = { ...comp.parts, Hopper: { nodes: [{ name: 'Hopper <1>' }] } };
	const edited = await editConfig(
		commented,
		[{ key: 'comp', json: comp }],
		[{ key: 'comp', json: { ...comp, parts } }],
		'doglog.jsonc',
	);
	expect(robots(edited)[0]!.parts).toEqual(parts);
	expect(edited).toContain(
		'\t\t\t\t"Intake": { "nodes": [{ "name": "Intake <1>" }] }, // Deploys\n\t\t\t\t"Hopper": { "nodes": [{ "name": "Hopper <1>" }] },\n',
	);
});
