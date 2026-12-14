// The `doglog.jsonc` (or `doglog.json`) file at the root of a robot project. Its JSON Schema is published at
// /doglog.schema.json for editors to validate it with, see `vite.config.ts`. Only Zod here and in `node-tree.ts`, so the
// build can import it.
import * as z from 'zod';
import { idOf, nodeTree, referencesOf } from './node-tree.ts';

const transform = z
	.strictObject({
		x: z.number().optional().describe("Meters toward the robot's front"),
		y: z.number().optional().describe("Meters toward the robot's left"),
		z: z.number().optional().describe('Meters up'),
		roll: z.number().optional().describe('Degrees about the X axis'),
		pitch: z.number().optional().describe('Degrees about the Y axis, positive points the front down'),
		yaw: z.number().optional().describe('Degrees about the Z axis, positive turns the front left'),
	})
	.describe('Like a WPILib Transform3d, rotations are applied as roll, then pitch, then yaw about the fixed axes');

export const transformAxes = ['x', 'y', 'z', 'roll', 'pitch', 'yaw'] as const;
export type TransformAxis = (typeof transformAxes)[number];
const angles = new Set<string>(['roll', 'pitch', 'yaw']);

/** Whether an axis turns, in degrees, instead of sliding, in meters */
export const isAngleAxis = (axis: TransformAxis): boolean => angles.has(axis);

export const angleUnits = ['degrees', 'radians', 'rotations'] as const;
export const lengthUnits = ['meters', 'inches'] as const;
export type PartUnit = (typeof angleUnits)[number] | (typeof lengthUnits)[number];
const turns: Partial<Record<string, number>> = { degrees: 360, radians: 2 * Math.PI, rotations: 1 };

/** A path inside the project's folder, ex. `cad/robot.glb` */
const modelPath = z
	.string()
	.min(1)
	.refine(
		(path) => !/^(?:[/\\]|[a-z]:)/iu.test(path) && !path.split(/[/\\]/u).includes('..'),
		'must be a path inside the project folder',
	)
	.describe('A glTF binary (.glb) file, relative to the project folder');

/** A CAN device as HOOT logs name it, its model and its ID from 0 to 62, ex. `TalonFX-11` */
const deviceKey = /^[A-Za-z0-9]+-(?:[0-9]|[1-5][0-9]|6[0-2])$/u;

export const deviceNamesSchema = z
	.record(
		z
			.string()
			.regex(/^[^/]+$/u, "can't have a /")
			.describe("The CAN bus, ex. `rio` or a CANivore's name"),
		z
			.record(
				z
					.string()
					.regex(
						/^(?:[A-Za-z0-9]+-)?(?:[0-9]|[1-5][0-9]|6[0-2])$/u,
						'must be an ID from 0 to 62, optionally prefixed by a model, ex. TalonFX-11',
					),
				z
					.string()
					.regex(/^[^/]+(?:\/[^/]+)*$/u, "can't start or end with a /, or have // in it")
					// Renamed devices would share entries with the device it's named like
					.refine((name) => !deviceKey.test(name.split('/')[0]!), "can't start with a model and an ID")
					.describe('The name of the device in DogLog Studio, a `/` groups devices, ex. `Shooter/Left`'),
			)
			.describe('The CAN devices on the bus, by ID or model and ID, ex. `TalonFX-11`'),
	)
	.superRefine((buses, context) => {
		for (const [bus, mappings] of Object.entries(buses)) {
			for (const key of Object.keys(mappings)) {
				const id = key.split('-')[1];
				if (id !== undefined && Object.hasOwn(mappings, id)) {
					context.addIssue({ code: 'custom', message: `specify a device type for every mapping at ${bus} ID ${id}` });
				}
			}
		}
		const names = Object.values(buses).flatMap((bus) => Object.values(bus));
		const seen = new Set<string>();
		for (const name of names) {
			if (seen.has(name)) {
				context.addIssue({ code: 'custom', message: `names two devices ${name}` });
				return;
			}
			seen.add(name);
		}
		const group = names.find((name) => names.some((other) => other.startsWith(`${name}/`)));
		if (group !== undefined) {
			const inside = names.find((other) => other.startsWith(`${group}/`))!;
			context.addIssue({ code: 'custom', message: `can't name a device ${group} and another ${inside}` });
		}
	})
	.describe("Names for the robot's CAN devices in HOOT logs, by CAN bus, then by ID or model and ID");

/** A robot's footprint with its bumpers, in meters */
export type RobotDimensions = { readonly length: number; readonly width: number };

/** The size of robots without `dimensions`, a typical robot with bumpers */
export const defaultRobotDimensions: RobotDimensions = { length: 0.9, width: 0.9 };

const meters = z.number().positive();

const dimensions = z
	.union(
		[
			meters.transform((size): RobotDimensions => ({ length: size, width: size })),
			z.strictObject({
				length: meters.describe("Meters from the robot's back bumper to its front bumper, along X"),
				width: meters.describe("Meters from the robot's right bumper to its left bumper, along Y"),
			}),
		],
		{ error: 'must be meters above 0, or a length and width in meters above 0' },
	)
	.describe(
		"The robot's footprint in meters, including bumpers, a number for a square robot. Robots on the 2D field, the swerve widget, and the swerve drivebase are drawn this size, 0.9 m square without it.",
	);

const part = z
	.strictObject({
		nodes: nodeTree
			.optional()
			.describe("Nodes of the robot's model that move as this part, with everything inside them"),
		exclude: nodeTree
			.optional()
			.describe(
				'Nodes inside `nodes` that move with what holds the part instead, with everything inside them, ex. a bracket in an assembly that stays put',
			),
		model: modelPath.optional().describe("A model of its own, instead of nodes of the robot's model"),
		entry: z
			.string()
			.min(1)
			.optional()
			.describe(
				'The entry that moves the part, a number along `axis`, or a Pose3d placing its pivot without one. Robot widgets show it without binding it.',
			),
		axis: z
			.enum(transformAxes)
			.optional()
			.describe(
				"The axis of the part's pivot its entry moves it along: x, y, or z slides it, and roll, pitch, or yaw turns it. Without one, its entry is a Pose3d, ex. for a four-bar.",
			),
		rest: z.number().optional().describe("The entry's value where the CAD placed the part, in `unit`, 0 without it"),
		ratio: z
			.number()
			.refine((ratio) => ratio !== 0, 'must not be 0')
			.optional()
			.describe(
				"How far the part moves per unit of its entry, 1 without it, ex. 0.5 for each stage of a cascade elevator whose entry is the carriage's height. A negative ratio moves it the other way. `rest` and the limits are in the entry's values, before the ratio.",
			),
		unit: z
			.enum([...angleUnits, ...lengthUnits])
			.optional()
			.describe(
				"The unit of the entry's values, `rest`, and the limits, inferred from the entry's metadata or name without it, or radians or meters when neither says",
			),
		parent: z
			.string()
			.optional()
			.describe("Another part this part rides on, its pose is then relative to the parent's pivot"),
		origin: transform.optional().describe("The pose of the part's pivot in robot coordinates, where the CAD placed it"),
		min: z
			.union([z.number(), transform])
			.optional()
			.describe(
				"Lower limit for the logged value on `axis` in `unit`, or without `axis`, for the logged pivot in the robot's coordinates or its parent's pivot frame. Each axis is optional and must be less than the corresponding max if set.",
			),
		max: z
			.union([z.number(), transform])
			.optional()
			.describe(
				"Upper limit for the logged value on `axis` in `unit`, or without `axis`, for the logged pivot in the robot's coordinates or its parent's pivot frame (degrees and meters). Each axis is optional and must be greater than the corresponding min if set, and within a turn of it for an angle.",
			),
	})
	.superRefine(({ nodes, exclude, model, axis, rest, ratio, unit, min, max }, context) => {
		if ((nodes === undefined) === (model === undefined)) {
			context.addIssue({ code: 'custom', message: 'needs either nodes or a model' });
		}
		if (exclude !== undefined && nodes === undefined) {
			context.addIssue({ code: 'custom', path: ['exclude'], message: 'needs nodes to exclude from' });
		}
		for (const [key, limit] of Object.entries({ min, max })) {
			if (limit !== undefined && (typeof limit === 'number') !== (axis !== undefined)) {
				const message = axis === undefined ? 'must be a transform without an axis' : `must be a number on ${axis}`;
				context.addIssue({ code: 'custom', path: [key], message });
			}
		}
		const needsAxis = Object.entries({ rest, ratio, unit }).find(([, value]) => value !== undefined)?.[0];
		if (axis === undefined && needsAxis !== undefined) {
			context.addIssue({ code: 'custom', path: [needsAxis], message: 'needs an axis' });
		} else if (axis && unit && (isAngleAxis(axis) ? lengthUnits : angleUnits).some((other) => other === unit)) {
			const kind = isAngleAxis(axis) ? 'an angle' : 'a length';
			context.addIssue({ code: 'custom', path: ['unit'], message: `must be ${kind} on ${axis}` });
		}
		const limits = (limit: typeof min) => (typeof limit === 'number' && axis ? { [axis]: limit } : limit);
		// A turn in the limits' unit, unchecked when a part with an axis reads its unit from its entry
		const turn = axis === undefined ? 360 : (turns[unit ?? ''] ?? Infinity);
		const lowers = limits(min);
		const uppers = limits(max);
		for (const each of transformAxes) {
			const lower = typeof lowers === 'object' ? lowers[each] : undefined;
			const upper = typeof uppers === 'object' ? uppers[each] : undefined;
			const path = (key: string) => (axis === undefined ? [key, each] : [key]);
			const name = (key: string) => (axis === undefined ? `${key}.${each}` : key);
			if (lower !== undefined && upper !== undefined && lower >= upper) {
				context.addIssue({ code: 'custom', path: path('min'), message: `must be less than ${name('max')}` });
			} else if (lower !== undefined && upper !== undefined && angles.has(each) && upper - lower > turn) {
				context.addIssue({ code: 'custom', path: path('max'), message: `must be within a turn of ${name('min')}` });
			}
		}
	});

/** Parts need parents among the robot's parts without cycles, and nodes no other part claims */
function checkParts(parts: Record<string, z.infer<typeof part>>, context: z.core.$RefinementCtx): void {
	const byName = new Map(Object.entries(parts));
	for (const [name, { parent }] of byName) {
		if (parent === undefined) {
			continue;
		}
		if (!byName.has(parent)) {
			context.addIssue({
				code: 'custom',
				path: [name, 'parent'],
				message: `${parent} isn't one of the robot's parts`,
			});
			return;
		}
		const seen = new Set([name]);
		for (let next: string | undefined = parent; next !== undefined; next = byName.get(next)?.parent) {
			if (seen.has(next)) {
				context.addIssue({ code: 'custom', path: [name, 'parent'], message: 'makes a cycle' });
				return;
			}
			seen.add(next);
		}
	}
	const claimed = new Map<string, string>();
	for (const [name, { nodes }] of byName) {
		for (const reference of referencesOf(nodes)) {
			const key = JSON.stringify(idOf(reference) ?? reference.map((level) => level.name));
			const other = claimed.get(key);
			if (other !== undefined) {
				context.addIssue({ code: 'custom', path: [name, 'nodes'], message: `claims a node ${other} already claims` });
				return;
			}
			claimed.set(key, name);
		}
	}
}

const robot = z
	.strictObject({
		name: z
			.string()
			.min(1)
			.describe("Shown in DogLog Studio's Robot option, and used to find the robot on other devices"),
		model: modelPath
			.optional()
			.describe(
				"The robot's body, a glTF binary (.glb) file relative to the project folder, the swerve drivebase is drawn without one",
			),
		mount: transform
			.optional()
			.describe("Moves every model from the CAD's coordinates to the robot's, whose origin is its center on the floor"),
		parts: z
			.record(z.string().min(1).describe('Used by `parent` and shown in widgets'), part)
			.superRefine((parts, context) => checkParts(parts, context))
			.optional()
			.describe(
				'Parts by name, moved by their entries, or by a Pose3d[] entry whose pose at each index places the part in the same place in this list',
			),
		dimensions: dimensions.optional(),
		devices: deviceNamesSchema.optional(),
	})
	.refine(({ model, parts }) => model !== undefined || parts === undefined, {
		message: 'parts need a model for the robot',
		path: ['parts'],
	})
	.describe('A robot to show in DogLog Studio');

/** A robot as it's written in the config, see `RobotConfig` for what it means */
export type RobotJson = z.input<typeof robot>;
export type PartJson = z.input<typeof part>;
/** A part with its name, which is its key in its robot's `parts` */
export type NamedPartJson = PartJson & { readonly name: string };

/** A robot's parts in the order the config lists them, with their names */
export function namedParts(parts: RobotJson['parts']): NamedPartJson[] {
	// oxlint-disable-next-line oxc/no-map-spread -- The config's parts are kept as they're written
	return Object.entries(parts ?? {}).map(([name, json]) => ({ ...json, name }));
}

/** A robot's names for its CAN devices, by CAN bus, then by ID or model and ID, ex. `{ rio: { 'TalonFX-11': 'Shooter/Left' } }` */
export type DeviceNames = z.infer<typeof deviceNamesSchema>;

export const projectSchema = z.strictObject({
	$schema: z.string().optional(),
	robots: z
		.array(robot)
		.min(1)
		.refine(
			(robots) => new Set(robots.map(({ name }) => name)).size === robots.length,
			'each robot needs a different name',
		)
		.describe('The robots to show in DogLog Studio, ex. a competition robot and its practice robot'),
});
