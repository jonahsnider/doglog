// oxlint-disable max-lines -- The schemas are shared by several command files, so they're kept together
// Input and output schemas shared by agent commands, see `agent/commands`.
import * as z from 'zod';
import { chartCount, themePresets, themes } from '../theme/choices.ts';
import {
	swerveDrivebaseId,
	storedOptionSchema,
	type WidgetInfo,
	type WidgetOptionInfo,
	widgetInfos,
	type WidgetTypeId,
} from '../widgets/widget-info.ts';

export type AgentPlatform = 'web' | 'desktop';

type Output<Schema extends z.ZodObject | undefined> = Schema extends z.ZodObject ? z.output<Schema> : undefined;

export type ToolHints = {
	readOnlyHint: boolean;
	destructiveHint: boolean;
	idempotentHint: boolean;
	openWorldHint: boolean;
};

export function toolHints(
	effect: 'read' | 'edit' | 'destructive',
	{ idempotent, openWorld }: { idempotent: boolean; openWorld: boolean },
): ToolHints {
	return {
		readOnlyHint: effect === 'read',
		destructiveHint: effect === 'destructive',
		idempotentHint: idempotent,
		openWorldHint: openWorld,
	};
}

export type CommandDefinition<
	Input extends z.ZodObject = z.ZodObject,
	Result extends z.ZodObject | undefined = z.ZodObject | undefined,
> = {
	title: string;
	annotations: ToolHints;
	webAnnotations?: ToolHints;
	description: string;
	input: Input;
	/** Input on the web, when some of `input` can't work there */
	webInput?: z.ZodObject;
	/** What it returns, left out when it returns nothing. Not strict, so parsing a result drops what it doesn't list. */
	output?: Result;
	/**
	 * One or two sentences saying what it did, sent before the result, see the agent-control spec's command results.
	 * A method, so every command fits `CommandDefinition` with its own result type.
	 */
	summary(result: Output<Result>, input: z.output<Input>): string;
	/** Platforms the command is offered on, all of them by default */
	platforms?: readonly AgentPlatform[];
	/** Handled by the desktop MCP server instead of a window */
	bridge?: true;
	/** Captures images, only offered where Studio supports capture */
	capture?: true;
};

/** A command, typing `summary` from its input and output */
export function command<Input extends z.ZodObject, Result extends z.ZodObject | undefined = undefined>(
	definition: CommandDefinition<Input, Result>,
): CommandDefinition<Input, Result> {
	return definition;
}

export const dashboardId = z.string().describe("The dashboard's ID, from `dashboard_list`");
export const paneId = z.string().describe("The pane's ID, from `dashboard_get`");
export const bindingId = z.string().describe("The binding's ID, from `dashboard_get`");

export const direction = z
	.enum(['row', 'column'])
	.describe('`row` puts panes side by side, left to right. `column` stacks them, top to bottom.');

export const size = z
	.number()
	.gt(0)
	.lt(1)
	.describe(
		"Share of its split's width (in a row) or height (in a column), from 0 to 1. Left out, panes share what's left evenly.",
	);

export const entryName = z
	.string()
	.min(1)
	.describe('Full entry name, ex. `/Robot/Drive/Pose`. Entries missing from the source can be bound too.');

export const color = z
	.int()
	.min(0)
	.max(chartCount - 1)
	.describe(`One of the theme's ${chartCount} chart colors, by index. Left out, the widget picks one.`);

export const hidden = z.boolean().describe('Listed in the legend but not drawn');

export const ghost = z
	.boolean()
	.describe(
		"Drawn see-through on the field, ex. for a setpoint. The `ghost` role is a robot with this on. Parts and mechanisms can't be ghosts, they follow their robot.",
	);

export const robot = z
	.string()
	.min(1)
	.describe(
		`A robot or ghost's robot in 3D: \`${swerveDrivebaseId}\` (the built-in swerve drivebase) or the name of a robot from a project the user added on their device`,
	);

function optionSchema(option: WidgetOptionInfo) {
	const schema = storedOptionSchema(option);
	if (!('choices' in option)) {
		return schema.nullable().optional().describe(`${option.label}: ${option.description} \`null\` unsets it.`);
	}
	const ids = option.choices.map((choice) => choice.id);
	const choice = option.openChoices
		? schema.describe(`\`${ids.join('`, `')}\`, or another choice from the user's device`)
		: schema;
	return choice
		.nullable()
		.optional()
		.describe(`${option.label}, \`${option.default}\` by default. \`null\` goes back to inferring it or the default.`);
}

export function optionsSchema(options: readonly WidgetOptionInfo[]) {
	return z.strictObject(Object.fromEntries(options.map((option) => [option.id, optionSchema(option)])));
}

const binding = z.strictObject({ entry: entryName, color: color.optional(), hidden: hidden.optional() });

function bindingSchema(info: WidgetInfo) {
	const [first, ...others] = info.roles.map((role) => role.id);
	const withRole =
		first === undefined
			? binding
			: binding.extend({
					role: z
						.enum([first, ...others])
						.optional()
						.describe(
							"How the widget shows the entry. Left out, it's inferred from the entry and the bindings before it.",
						),
				});
	return info.id === 'field'
		? withRole.extend({
				ghost: ghost.optional(),
				robot: robot.optional().describe(`${robot.description}. Left out, it's the first robot's.`),
				connectedFrom: z
					.array(z.int().nonnegative())
					.optional()
					.describe(
						"Indexes of this widget's bindings (from 0) to draw lines from, ex. from the robot to seen AprilTags. Each must be a single robot, ghost, or point.",
					),
			})
		: withRole;
}

type BindingInput = {
	entry: string;
	role?: string | undefined;
	color?: number | undefined;
	hidden?: boolean | undefined;
	ghost?: boolean | undefined;
	connectedFrom?: number[] | undefined;
	robot?: string | undefined;
};

export type WidgetInput = {
	type: WidgetTypeId | `${string}/${string}`;
	options?: Record<string, string | null | undefined> | undefined;
	bindings?: BindingInput[] | undefined;
};

/** A widget of each type, as a union so each type's options and roles are listed */
export function widgetSchema(withBindings: boolean): z.ZodType<WidgetInput> {
	const builtIns = widgetInfos.map((info) => {
		const bindings = z
			.array(bindingSchema(info))
			.optional()
			.describe(
				`Entries to show, in order. Accepted kinds: ${info.accepts.join(', ')}. Left out, the widget starts like one the user adds.`,
			);
		return z
			.strictObject({
				type: z.literal(info.id),
				...(info.options.length > 0 && { options: optionsSchema(info.options).optional() }),
				...(withBindings && info.accepts.length > 0 && { bindings }),
			})
			.describe(`${info.name}: ${info.description}`);
	});
	const custom = z.strictObject({
		type: z
			.string()
			.regex(/^[^/]+\/[^/]+$/u)
			.describe('Active extension widget type, <extension ID>/<widget ID>'),
		options: z
			.record(z.string(), z.string().nullable())
			.optional()
			.describe('Option values as strings, or null to reset'),
		...(withBindings && { bindings: z.array(binding.extend({ role: z.string().min(1).optional() })).optional() }),
	});
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- TypeScript can't infer the shapes built from `widgetInfos`
	return z.union([...builtIns, custom]) as unknown as z.ZodType<WidgetInput>;
}

export const widgetWithBindings = widgetSchema(true);

export type LayoutInput =
	| { kind: 'pane'; widget?: WidgetInput | undefined; size?: number | undefined }
	| { kind: 'split'; direction: 'row' | 'column'; size?: number | undefined; children: LayoutInput[] };

export const layoutSchema: z.ZodType<LayoutInput> = z
	.discriminatedUnion('kind', [
		z.strictObject({
			kind: z.literal('pane'),
			widget: widgetWithBindings.optional().describe('Left out, the pane is empty'),
			size: size.optional(),
		}),
		z.strictObject({
			kind: z.literal('split'),
			direction,
			size: size.optional(),
			get children() {
				return z.array(layoutSchema).min(2).describe('Panes or splits, left to right or top to bottom');
			},
		}),
	])
	.describe('A pane, or a split of panes and splits. No IDs, Studio assigns them.');

export const settingsSchema = z.strictObject({
	theme: z.enum(themes).optional().describe('Use light mode, dark mode, or the system setting'),
	themePreset: z
		.enum(themePresets)
		.optional()
		.describe(
			"Theme color: DogLog maroon (`doglog`), match13 blue, FrogLog green and blue (`froglog`), HogLog pastel pink (`hoglog`), `neutral` gray, `frc-colors` for the team's colors from frc-colors.com (the Cloud team's number, or `robotTarget`'s team number), or `custom` for `themeColor`",
		),
	themeColor: z
		.string()
		.regex(/^#[\da-f]{6}$/iu)
		.optional()
		.describe('Hex color the `custom` theme preset is generated from, ex. `#1c1816`'),
	highContrast: z
		.boolean()
		.optional()
		.describe("Whether to use high contrast colors even when the system doesn't ask for more contrast"),
	reduceMotion: z
		.boolean()
		.optional()
		.describe("Whether to skip animations even when the system doesn't ask to reduce motion"),
	reduceTransparency: z
		.boolean()
		.optional()
		.describe(
			"Whether the desktop app's window frame is solid even when the system doesn't ask to reduce transparency",
		),
	name: z
		.string()
		.optional()
		.describe("The user's name, shown to others in shared dashboards. Blank shows an anonymous name."),
	robotTarget: z
		.string()
		.optional()
		.describe(
			"Team number or IP address of the robot, ex. `581` or `10.5.81.2`. Connecting uses it, or the Cloud team's default team number while it's blank.",
		),
	mediaControls: z
		.boolean()
		.optional()
		.describe('Whether media keys and the system media controls play, pause, and seek logs'),
	naturalScrolling: z
		.boolean()
		.optional()
		.describe("Whether scrolling the timeline follows natural scrolling, in browsers that don't report it"),
});

export const sourceTime = z
	.number()
	.describe(
		"Seconds on the source's clock, see `timeline_get`. Times outside the source's range go to its start or end.",
	);

/** Where a command saves `file`, ex. `the PNG` */
export function savePath(file: string) {
	return z
		.string()
		.min(1)
		.optional()
		.describe(`Absolute path to save ${file} to. Left out, it goes in a new file in the temporary folder.`);
}

export const empty = z.strictObject({});

// Outputs. They aren't strict, so parsing a result drops fields they don't list.

const problems = z.array(z.string()).optional().describe('What keeps it from showing what was meant');

const describedBinding = z.object({
	id: z.string(),
	entry: z.string(),
	role: z.string().optional(),
	color: z.int().optional(),
	hidden: z.literal(true).optional(),
	ghost: z.literal(true).optional(),
	robot: z.string().optional(),
	connectedFrom: z.array(z.string()).optional().describe('IDs of the bindings lines are drawn from'),
	problems,
});

const describedWidget = z.object({
	type: z.string(),
	options: z.record(z.string(), z.string()).optional(),
	bindings: z.array(describedBinding).optional(),
	problems,
});

type DescribedLayout =
	| { kind: 'pane'; id: string; size?: number | undefined; widget: z.output<typeof describedWidget> | null }
	| { kind: 'split'; id: string; size?: number | undefined; direction: 'row' | 'column'; children: DescribedLayout[] };

const shareOfSplit = z.number().optional().describe("Share of its parent split, left out for the dashboard's root");

const describedLayout: z.ZodType<DescribedLayout> = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('pane'), id: z.string(), size: shareOfSplit, widget: describedWidget.nullable() }),
	z.object({
		kind: z.literal('split'),
		id: z.string(),
		size: shareOfSplit,
		direction: z.enum(['row', 'column']),
		get children() {
			return z.array(describedLayout);
		},
	}),
]);

/** A dashboard as `dashboard_get` returns it */
export const describedDashboard = z.object({
	id: z.string(),
	name: z.string(),
	locked: z.boolean(),
	problems,
	layout: describedLayout,
});

/** `1 pane`, `2 panes` */
export function count(amount: number, noun: string, plural = `${noun}s`): string {
	return `${amount} ${amount === 1 ? noun : plural}`;
}

function panes(layout: DescribedLayout): Extract<DescribedLayout, { kind: 'pane' }>[] {
	return layout.kind === 'pane' ? [layout] : layout.children.flatMap((child) => panes(child));
}

/** A dashboard result's summary, ex. `Created "Drivetrain": 3 panes, 1 problem.` */
export function dashboardSummary(action: string) {
	return ({ name, layout, problems: own = [] }: z.output<typeof describedDashboard>) => {
		const all = panes(layout);
		const problemCount =
			own.length +
			all.reduce(
				(total, { widget }) =>
					total +
					(widget?.problems?.length ?? 0) +
					(widget?.bindings ?? []).reduce((sum, binding) => sum + (binding.problems?.length ?? 0), 0),
				0,
			);
		const problemText = problemCount === 0 ? '' : `, ${count(problemCount, 'problem')} (see \`problems\`)`;
		return `${action} "${name}": ${count(all.length, 'pane')}${problemText}.`;
	};
}

/** Where a command saved a file */
export const savedFile = z.object({ path: z.string() });

const computedProblem = z.object({
	code: z.string(),
	message: z.string(),
	from: z.int().describe('Offset in the formula where it starts'),
	to: z.int(),
	text: z.string().describe('The part of the formula it is about'),
});

export const computedCheck = z.object({
	errors: z.array(computedProblem).describe('What stops it from being saved'),
	sources: z.array(
		z.object({
			source: z.object({ id: z.string(), name: z.string() }),
			inputs: z.array(
				z.object({
					path: z.string(),
					entry: z.string().nullable().describe('The entry the path resolves to, `null` when missing'),
				}),
			),
			type: z.string().nullable(),
			unit: z.string().nullable(),
			problems: z.array(computedProblem),
			samples: z.array(z.object({ time: z.number(), value: z.unknown() })),
		}),
	),
});

export const describedSources = z.object({
	sources: z.array(
		z.object({
			id: z.string(),
			type: z.enum(['live', 'log']),
			fileName: z.string().optional().describe("A log's file name"),
			host: z.string().optional().describe("The live session's robot or simulator"),
			status: z.string(),
			visible: z.boolean(),
			timeBase: z.boolean().describe('Whether times are on its clock, see `timeline_get`'),
			entries: z.int(),
		}),
	),
});

export const describedTimeline = z.object({
	time: z.number().nullable(),
	start: z.number().nullable(),
	end: z.number().nullable(),
	live: z.boolean().describe('Whether the cursor follows live data'),
});

export const describedSettings = settingsSchema.required();
