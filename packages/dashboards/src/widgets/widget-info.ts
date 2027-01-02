// oxlint-disable max-lines -- Every widget type's info is kept together, it's mostly descriptions for agents
// What there is to know about each widget type besides how it's drawn: its accepted entries, roles, and options.
// `widgets/definitions` adds how options are inferred, and Studio adds how each is drawn.
import * as z from 'zod';
import type { EntryKind } from '../data/entry-kind.ts';

const overlayKeys = z.array(z.string().regex(/^[\w.-]+:.+/u));
export function fieldOverlayKeys(value: string): string[] | undefined {
	try {
		return overlayKeys.safeParse(JSON.parse(value)).data;
	} catch {
		return undefined;
	}
}

export type BindableKind = Exclude<EntryKind, 'unsupported'>;

/** Every bindable kind but Mechanism2d, which only the robot and field widgets can draw */
const valueKinds: readonly BindableKind[] = [
	'number',
	'boolean',
	'string',
	'number[]',
	'boolean[]',
	'string[]',
	'struct',
	'struct[]',
];

type Role = { readonly id: string; readonly label: string };

export const gamePieceRoles = {
	fuel: { id: 'fuel', label: 'Fuel' },
	coral: { id: 'coral', label: 'Coral' },
	algae: { id: 'algae', label: 'Algae' },
	note: { id: 'note', label: 'Note' },
	cone: { id: 'cone', label: 'Cone' },
	cube: { id: 'cube', label: 'Cube' },
} as const satisfies Record<string, Role>;

/** The roles bindings can take in each widget, see `WidgetType.roles`. IDs are saved in dashboards, don't change them. */
export const widgetRoles = {
	tuning: {
		tunable: { id: 'tunable', label: 'Tunable' },
		list: { id: 'list', label: 'List' },
		pairs: { id: 'pairs', label: 'Pairs' },
		triplets: { id: 'triplets', label: 'Triplets' },
	},
	leds: { strip: { id: 'strip', label: 'LED strip' } },
	graph: {
		left: { id: 'left', label: 'Left axis' },
		right: { id: 'right', label: 'Right axis' },
		bands: { id: 'bands', label: 'Bands' },
	},
	swerve: {
		states: { id: 'states', label: 'Module states' },
		positions: { id: 'positions', label: 'Module positions' },
		speeds: { id: 'speeds', label: 'Robot-relative speeds' },
		fieldSpeeds: { id: 'fieldSpeeds', label: 'Field-relative speeds' },
		heading: { id: 'heading', label: 'Heading' },
	},
	field: {
		shape: { id: 'shape', label: 'Shape' },
		path: { id: 'path', label: 'Path' },
		points: { id: 'points', label: 'Points' },
		point: { id: 'point', label: 'Point' },
		ghost: { id: 'ghost', label: 'Ghost' },
		robot: { id: 'robot', label: 'Robot' },
		camera: { id: 'camera', label: 'Camera' },
		...gamePieceRoles,
		// Only drawn in 3D, on a robot, like the robot widget's roles
		parts: { id: 'parts', label: 'Parts' },
		side: { id: 'side', label: 'XZ plane' },
		front: { id: 'front', label: 'YZ plane' },
		top: { id: 'top', label: 'XY plane' },
	},
	robot: {
		side: { id: 'side', label: 'XZ plane' },
		front: { id: 'front', label: 'YZ plane' },
		top: { id: 'top', label: 'XY plane' },
		parts: { id: 'parts', label: 'Parts' },
	},
} as const satisfies Record<string, Record<string, Role>>;

/** The parts of a `WidgetOption` that don't depend on the app, see there */
export type WidgetOptionInfo = {
	/** Saved in dashboards, don't change it */
	readonly id: string;
	/** Shown in the widget options, ex. `Orientation` */
	readonly label: string;
	readonly default: string;
} & (
	| ChoiceOptionInfo
	| {
			readonly description: string;
			readonly schema: z.ZodString | z.ZodCodec<z.ZodString, z.ZodNumber>;
			readonly format?: 'color' | 'custom';
	  }
);

type Choice = { readonly id: string; readonly label: string };
type ChoiceOptionInfo = {
	readonly choices: readonly Choice[];
	readonly schema:
		| z.ZodString
		| z.ZodEnum<Record<string, string>>
		| z.ZodCodec<z.ZodEnum<Record<string, string>>, z.ZodBoolean>;
	readonly openChoices?: true;
};

export function choiceOptions(choices: readonly Choice[]) {
	return { choices, schema: z.enum(choices.map(({ id }) => id)) };
}

export function booleanOptions(off: string, on: string) {
	return {
		choices: [
			{ id: off, label: 'Off' },
			{ id: on, label: 'On' },
		],
		schema: z.codec(z.enum([off, on]), z.boolean(), {
			decode: (value) => value === on,
			encode: (value) => (value ? on : off),
		}),
	};
}

/** Dashboards and agent commands store the original string, extensions use the decoded number. */
export function numberOption(schema: z.ZodNumber, pattern = /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/iu) {
	const input = z
		.string()
		.regex(pattern)
		.refine((value) => schema.safeParse(Number(value)).success, 'Choose a value within the allowed range.');
	return z.codec(input, schema, { decode: Number, encode: String });
}

export function storedOptionSchema(option: WidgetOptionInfo) {
	return option.schema instanceof z.ZodCodec ? option.schema.in : option.schema;
}

/** The Driver Station's joystick ports */
export const controllerPorts = [0, 1, 2, 3, 4, 5] as const;

export const swerveDrivebaseId = 'swerve-drivebase';

/** The options of each widget that has them, see `WidgetType.options` */
export const widgetOptions = {
	graph: {
		angleWrap: {
			id: 'angleWrap',
			label: 'Wrap angles',
			...choiceOptions([
				{ id: 'off', label: 'Off' },
				{ id: 'signed', label: '−180° to 180°' },
				{ id: 'positive', label: '0° to 360°' },
			]),
			default: 'off',
		},
	},
	leds: {
		columns: {
			schema: numberOption(z.int().min(1), /^[1-9]\d*$/u),
			id: 'columns',
			label: 'Columns',
			description: 'Positive number of columns as a decimal integer, default 10.',
			default: '10',
		},
		order: {
			id: 'order',
			label: 'Order',
			...choiceOptions([
				{ id: 'row', label: 'Row major' },
				{ id: 'column', label: 'Column major' },
			]),
			default: 'row',
		},
		start: {
			id: 'start',
			label: 'Start',
			...choiceOptions([
				{ id: 'upper-left', label: 'Upper left' },
				{ id: 'lower-left', label: 'Lower left' },
				{ id: 'upper-right', label: 'Upper right' },
				{ id: 'lower-right', label: 'Lower right' },
			]),
			default: 'upper-left',
		},
		serpentine: {
			id: 'serpentine',
			label: 'Serpentine',
			...booleanOptions('off', 'on'),
			default: 'off',
		},
	},
	field: {
		view: {
			id: 'view',
			label: 'View',
			...choiceOptions([
				{ id: '2d', label: '2D' },
				{ id: '3d', label: '3D' },
			]),
			default: '2d',
		},
		// Matches the modules in `field/seasons`, the newest is the default, see `seasons.test.ts`
		season: {
			id: 'season',
			label: 'Season',
			choices: ['2023', '2024', '2025', '2026'].map((id) => ({ id, label: id })),
			// A newer year, or a field from an extension as `extensionId:fieldId`, stays picked where it isn't available
			schema: z.string().regex(/^(?:\d{4}|[\w.-]+:.+)$/u),
			openChoices: true,
			default: '2026',
		},
		coordinates: {
			id: 'coordinates',
			label: 'WPILib coordinates',
			...choiceOptions([
				{ id: 'blue-wall', label: '2026' },
				{ id: 'center', label: '2027' },
			]),
			default: 'blue-wall',
		},
		orientation: {
			id: 'orientation',
			label: 'Orientation',
			...choiceOptions([
				{ id: 'blue-left', label: 'Blue left' },
				{ id: 'red-left', label: 'Red left' },
				{ id: 'blue-top', label: 'Blue top' },
				{ id: 'red-top', label: 'Red top' },
			]),
			default: 'blue-left',
		},
		stagedGamePieces: {
			id: 'stagedGamePieces',
			label: 'Staged game pieces',
			...choiceOptions([
				{ id: 'shown', label: 'Shown' },
				{ id: 'hidden', label: 'Hidden' },
			]),
			default: 'shown',
		},
		fieldBorder: {
			id: 'fieldBorder',
			label: 'Field border',
			...choiceOptions([
				{ id: 'solid', label: 'Solid' },
				{ id: 'see-through', label: 'See-through' },
			]),
			default: 'solid',
		},
		fov: {
			schema: numberOption(z.int().min(30).max(90), /^(?:[3-8][0-9]|90)$/u),
			id: 'fov',
			label: 'Field of view',
			description: "The 3D camera's vertical field of view in whole degrees from 30 to 90.",
			default: '45',
		},
		overlays: {
			format: 'custom',
			id: 'overlays',
			label: 'Field overlays',
			description:
				'A JSON array of extension overlays shown on this field. Each key is the extension ID, a colon and the overlay name.',
			schema: z.string().refine((value) => fieldOverlayKeys(value) !== undefined),
			default: '[]',
		},
		robot: {
			format: 'custom',
			id: 'robot',
			label: 'Robot',
			description: `What robots and ghosts are drawn as in 3D when neither they nor the first robot pick a \`robot\`: \`${swerveDrivebaseId}\` (the built-in swerve drivebase) or the name of a robot from a project the user added on their device. Set when the widget is added, to the robot the user picked last.`,
			schema: z.string().regex(/\S/u),
			default: '',
		},
	},
	robot: {
		view: {
			id: 'view',
			label: 'View',
			...choiceOptions([
				{ id: '2d', label: '2D' },
				{ id: '3d', label: '3D' },
			]),
			default: '3d',
		},
		robot: {
			id: 'robot',
			label: 'Robot',
			schema: z.string().min(1),
			choices: [{ id: swerveDrivebaseId, label: 'Swerve drivebase' }],
			default: swerveDrivebaseId,
			openChoices: true,
		},
	},
	controller: {
		controller: {
			id: 'controller',
			label: 'Controller',
			...choiceOptions(controllerPorts.map((port) => ({ id: String(port), label: String(port) }))),
			default: '0',
		},
		layout: {
			id: 'layout',
			label: 'Layout',
			...choiceOptions([
				{ id: 'xbox', label: 'Xbox' },
				{ id: 'playstation', label: 'PlayStation' },
			]),
			default: 'xbox',
		},
		axisValues: {
			id: 'axisValues',
			label: 'Show axis values',
			...booleanOptions('off', 'on'),
			default: 'off',
		},
	},
	video: {
		video: {
			format: 'custom',
			id: 'video',
			label: 'Video',
			description:
				"A YouTube link, the name of a video file on the user's device, ex. `qual12.mp4`, or `run:<camera>` for the video from that camera, ex. `run:Stands`, of the time base log's run in the team's runs, switching between the camera's clips as the cursor reaches each one. In the desktop app, an absolute path to a video file is accepted too, only its name is saved with the dashboard. Changing it to a link or file should also set `sync`, run videos use the sync Cloud keeps with the video.",
			schema: z.string().regex(/\S/u),
			default: '',
		},
		sync: {
			format: 'custom',
			id: 'sync',
			label: 'Sync',
			description:
				'Lines the video up with the timeline as `<source seconds>=<video seconds>`, ex. `83=296.5` shows 4:56.50 in the video when the timeline cursor is at 1:23.00. Source seconds count from the start of the log or live session. Not set, the source and video start together.',
			schema: z.string().regex(/^\d+(?:\.\d+)?=\d+(?:\.\d+)?$/u),
			default: '',
		},
	},
	camera: {
		camera: {
			format: 'custom',
			id: 'camera',
			label: 'Camera',
			description: 'The name advertised by the live camera, not its stream URL.',
			schema: z.string().regex(/\S/u),
			default: '',
		},
		rotation: {
			id: 'rotation',
			label: 'Rotation',
			...choiceOptions([
				{ id: '0', label: '0°' },
				{ id: '90', label: '90°' },
				{ id: '180', label: '180°' },
				{ id: '270', label: '270°' },
			]),
			default: '0',
		},
	},
} as const satisfies Record<string, Record<string, WidgetOptionInfo>>;

export type WidgetInfo = {
	/** Saved in dashboards, don't change it */
	readonly id: string;
	/** Shown in the pane header and widget picker, ex. `Swerve` */
	readonly name: string;
	/** What the widget shows and how, for agents */
	readonly description: string;
	/** Kinds of entries that can be bound, none for widgets that don't show entries (ex. the notepad) */
	readonly accepts: readonly BindableKind[];
	/** Every role a binding can take, see `widgetRoles` */
	readonly roles: readonly Role[];
	readonly options: readonly WidgetOptionInfo[];
	/** Entries bound to a newly added widget, ex. the console's `/console` and `/messages` */
	readonly defaultEntryNames?: readonly string[];
	/** Shown in the pane header and suggested dashboard names instead of `name`, ex. `Controller 2` */
	readonly title?: (options: Readonly<Record<string, string>>) => string;
};

export const consoleEntryNames: readonly string[] = ['/console', '/messages', '/RealOutputs/Console'];

/** Every widget type, in the order they're listed in the widget picker, see `widgetTypes` */
export const widgetInfos = [
	{
		id: 'graph',
		name: 'Graph',
		description:
			"Plots entries over time. Numbers go on the left or right axis (`left`, `right`), or are shown as colored bands (`bands`); booleans, strings and Commands v3 scheduler snapshots (proto:wpi.proto.ProtobufScheduler) can only be bands. A number goes on the right axis when its unit measures something else than the left axis's. The `angleWrap` option folds angular lines into one turn in their display units, centered on zero (`signed`) or starting at zero (`positive`), defaulting to `off`.",
		accepts: ['number', 'boolean', 'string', 'struct'],
		roles: Object.values(widgetRoles.graph),
		options: Object.values(widgetOptions.graph),
	},
	{
		id: 'field',
		name: 'Field',
		description:
			"The FRC field, seen from above or in 3D (the `view` option, `2d` or `3d`). Pose2d and Pose3d can be a `robot`, `ghost` (ex. a setpoint), or `point`; the first pose is the robot and later ones ghosts. Translations are a `point`. Pose and translation arrays are `points` or a `path` (inferred from names like `path` or `trajectory`). Any pose or translation, including arrays, can also draw a game piece (`fuel`, `coral`, `algae`, `note`, `cone`, or `cube`). Rectangle2d and Ellipse2d (and arrays of them) are a `shape`. A single robot, ghost, point, or game piece can be connected to another binding to draw lines from it, ex. from the robot to the AprilTags it sees. In 3D, a Pose3d[] can place a robot project's `parts` (inferred from names containing `component`), a Pose3d can move one part (`part:` and the part's name), as can a number (or a Rotation2d for an angle) for a part with an axis in its config, and Mechanism2d entries are drawn on a robot's `side` (XZ, the default), `front` (YZ), or `top` (XY) plane; connect them from a robot or ghost to attach them to it, or they're drawn on the only robot. Each robot and ghost binding can pick its `robot`, as in the robot widget's option, defaulting to the first robot's. The `view` option is inferred as 3D when a parts or mechanism binding is bound. The `season` option is the year of the field drawn (`2023` onward), or a field from an extension as `extensionId:fieldId`, inferred from the year the source is from, and the newest season when that's unknown or has no field. The `coordinates` option is `blue-wall` (WPILib 2026, origin at the blue alliance wall) or `center` (WPILib 2027, origin at the center with +X toward blue), inferred from the WPILib version the robot published. The `orientation` option supports landscape (`blue-left`, `red-left`) and portrait (`blue-top`, `red-top`), and defaults to putting +X on the right, in 3D the camera starts turned the same way. The `stagedGamePieces` option (`shown` or `hidden`) draws the game pieces staged at the start of a match in both views. In 3D, the `fieldBorder` option (`solid` or `see-through`) makes the guardrails and alliance walls mostly clear, and the `fov` option is the camera's vertical field of view in degrees (`30` to `90`, default `45`).",
		accepts: ['struct', 'struct[]', 'mechanism2d', 'number'],
		roles: Object.values(widgetRoles.field),
		options: Object.values(widgetOptions.field),
	},
	{
		id: 'robot',
		name: 'Robot',
		description: `The robot in 2D or 3D. Mechanism2d entries are drawn on a plane of the robot: \`side\` (XZ, the default), \`front\` (YZ), or \`top\` (XY). A Pose3d entry moves one part of a robot project's CAD model (\`part:\` and the part's name), as does a number (or a Rotation2d for an angle) for a part with an axis in its config, and the widget lists the entries of the robot's parts on its own. A Pose3d[] entry places the parts by index (\`parts\`). The \`view\` option defaults to 2D when only a mechanism is bound. The \`robot\` option is \`${swerveDrivebaseId}\` (the built-in swerve drivebase) or the name of a robot from a project the user added on their device.`,
		accepts: ['mechanism2d', 'struct', 'struct[]', 'number'],
		roles: Object.values(widgetRoles.robot),
		options: Object.values(widgetOptions.robot),
	},
	{
		id: 'swerve',
		name: 'Swerve',
		description:
			"A swerve drive seen from above. Roles follow the entry type: SwerveModuleState[] or SwerveModuleVelocity[] are `states`, SwerveModulePosition[] are `positions`, ChassisSpeeds or ChassisVelocities are robot-relative `speeds` or field-relative `fieldSpeeds` (inferred from names containing `field`), and a Rotation2d, Pose2d, Pose3d, or number is the `heading`. When the heading comes from a pose shown on a field widget, the drawing turns to match that field. The `robot` option, as in the robot widget, shapes the chassis like that robot's dimensions.",
		accepts: ['number', 'struct', 'struct[]'],
		roles: Object.values(widgetRoles.swerve),
		options: [widgetOptions.robot.robot],
	},
	{
		id: 'histogram',
		name: 'Histogram',
		description:
			'Shows how the values of numeric entries are distributed over the time range graphs show, each entry a series in one histogram, with summary statistics for each.',
		accepts: ['number'],
		roles: [],
		options: [],
	},
	{
		id: 'table',
		name: 'Table',
		description:
			"A spreadsheet of the bound entries' values over time, a column per entry and a row per time any of them was logged, with the timeline cursor's row highlighted. Accepts every kind but Mechanism2d.",
		accepts: valueKinds,
		roles: [],
		options: [],
	},
	{
		id: 'value',
		name: 'Value',
		description:
			'Shows one number, boolean or string at the cursor in large text. Replays Driver Station display updates including cursor movement and colors.',
		accepts: ['number', 'boolean', 'string'],
		roles: [],
		options: [],
	},
	{
		id: 'console',
		name: 'Console',
		description:
			'Shows logged text in time order. By default, it includes robot console output and Driver Station messages.',
		accepts: ['string'],
		roles: [],
		options: [],
		defaultEntryNames: consoleEntryNames,
	},
	{
		id: 'controller',
		name: 'Controller',
		description:
			"A Driver Station controller's buttons and sticks. Doesn't take entries: pick the joystick port with the `controller` option. The `layout` option is inferred from the controller's name.",
		accepts: [],
		roles: [],
		options: Object.values(widgetOptions.controller),
		title: (options) => `Controller ${options['controller']}`,
	},
	{
		id: 'video',
		name: 'Video',
		description:
			"A video of the match that follows the timeline cursor for a log or live session, ex. the broadcast or a recording from the stands. Doesn't take entries: set the `video` and `sync` options. Each video widget has one video, use several for more cameras.",
		accepts: [],
		roles: [],
		options: Object.values(widgetOptions.video),
	},
	{
		id: 'camera',
		name: 'Camera',
		description: 'Shows a live robot camera feed while following live data. Does not take entries or record frames.',
		accepts: [],
		roles: [],
		options: Object.values(widgetOptions.camera),
		title: ({ camera = '' }) => (camera === '' ? 'Camera' : camera),
	},
	{
		id: 'tuning',
		name: 'Tuning',
		description:
			'Stage and apply changes to live robot values under /Tunables, /Tunable, or /Tuning and topics marked as mutable. Array roles set the number of values per row.',
		accepts: ['number', 'boolean', 'string', 'number[]', 'boolean[]', 'string[]'],
		roles: Object.values(widgetRoles.tuning),
		options: [],
	},
	{
		id: 'notepad',
		name: 'Notepad',
		description: "Notes the user types, shared by the notepads on one dashboard. Doesn't take entries.",
		accepts: [],
		roles: [],
		options: [],
	},
	{
		id: 'leds',
		name: 'LEDs',
		description:
			'Shows addressable LED strips at the timeline cursor. Bind a string array per strip, one #RRGGBB color per LED in index order. Set columns, row or column order, and the starting corner to match the wiring. Serpentine reverses every other row or column.',
		accepts: ['string[]', 'struct', 'struct[]'],
		roles: Object.values(widgetRoles.leds),
		options: Object.values(widgetOptions.leds),
	},
] as const satisfies readonly WidgetInfo[];

export type WidgetTypeId = (typeof widgetInfos)[number]['id'];

export type KnownWidgetInfo = WidgetInfo & { readonly id: WidgetTypeId };

export function getWidgetInfo(id: string): KnownWidgetInfo | undefined {
	return widgetInfos.find((info) => info.id === id);
}
