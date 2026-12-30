import { setRobotPartsSource } from '../three/robot-parts.ts';
import { expect, test } from 'vite-plus/test';
import { createBindingsEdit } from './layout-edits.ts';
import { describeLayout } from './describe-layout.ts';
import { checkBinding, createInputLayout } from './layouts.ts';
import type { LayoutInput } from './schemas.ts';
import { type EntryInfo, getEntryKind } from '../data/entry-kind.ts';
import { panes, type PaneNode } from '../panes/layout.ts';
import { getWidgetDefinition } from '../widgets/definitions.ts';
import { widgetBindings } from '../widgets/bindings.ts';

const entries = new Map(
	(
		[
			['/Drive/Pose', 'struct:Pose2d'],
			['/Drive/Setpoint', 'struct:Pose2d'],
			['/Vision/Tags', 'struct:Pose3d[]'],
			['/Arm/Angle', 'double'],
		] as const
	).map(([name, type]): [string, EntryInfo] => [name, { name, type, kind: getEntryKind(type), metadata: {} }]),
);
const entryOf = (name: string) => entries.get(name);
const context = { widgetType: getWidgetDefinition, entryOf };

function split(children: LayoutInput[]): LayoutInput {
	return { kind: 'split', direction: 'row', children };
}

test('layouts are created with new IDs, bindings, roles, and options', () => {
	const layout = createInputLayout(
		split([
			{
				kind: 'pane',
				size: 0.7,
				widget: {
					type: 'field',
					options: { orientation: 'red-left' },
					bindings: [
						{ entry: '/Drive/Pose' },
						{ entry: '/Drive/Setpoint', role: 'point' },
						{ entry: '/Vision/Tags', connectedFrom: [0] },
					],
				},
			},
			{ kind: 'pane', widget: { type: 'console' } },
		]),
		context,
	);

	const [field, console] = panes(layout);
	const [pose, setpoint, tags] = widgetBindings(field?.widget);
	expect(field?.size).toBe(0.7);
	expect(field?.widget?.config).toMatchObject({ options: { orientation: 'red-left' } });
	expect(setpoint?.role).toBe('point');
	expect(tags?.sources).toEqual([pose?.id]);
	// Widgets left without bindings start like ones the user adds
	expect(widgetBindings(console?.widget).map((binding) => binding.name)).toEqual([
		'/console',
		'/messages',
		'/RealOutputs/Console',
	]);
	expect(new Set([layout.id, field?.id, console?.id, pose?.id, setpoint?.id, tags?.id]).size).toBe(6);
});

test('binding_create returns the new poses in order and leaves listed robot parts alone', ({ onTestFinished }) => {
	setRobotPartsSource(() => ({ Competition: [{ name: 'Hood', entry: '/Hood/Pose' }] }));
	onTestFinished(() => setRobotPartsSource(() => ({})));
	const layout = createInputLayout(
		{
			kind: 'pane',
			widget: { type: 'field', options: { robot: 'Competition' }, bindings: [{ entry: '/Drive/Pose' }] },
		},
		context,
	);
	const created = createBindingsEdit(
		layout,
		{
			dashboardId: 'dashboard',
			paneId: layout.id,
			bindings: [{ entry: '/Drive/Setpoint', role: 'robot' }, { entry: '/Drive/Setpoint' }],
		},
		context,
	);
	const [first, second] = created.bindingIds;
	expect(created.bindingIds).toHaveLength(2);
	expect(first).not.toBe(second);
	expect(describeLayout(created.layout, context, true, false)).toMatchObject({
		widget: {
			bindings: [
				{ entry: '/Drive/Pose', role: 'robot' },
				{ id: first, entry: '/Drive/Setpoint', role: 'robot', ghost: undefined },
				{ id: second, entry: '/Drive/Setpoint', role: 'ghost' },
				{ entry: '/Hood/Pose', role: 'part:Hood' },
				{ id: `${first}:part:Hood`, role: 'part:Hood' },
			],
		},
	});
});

test('agents can draw any field binding as a ghost or not', () => {
	const layout = createInputLayout(
		{
			kind: 'pane',
			widget: {
				type: 'field',
				bindings: [
					{ entry: '/Drive/Pose', ghost: true },
					// Without `ghost`, a second pose is one
					{ entry: '/Drive/Setpoint', ghost: false },
					{ entry: '/Vision/Tags', ghost: true },
				],
			},
		},
		context,
	);
	expect(describeLayout(layout, context, true, false)).toMatchObject({
		widget: {
			bindings: [
				{ role: 'ghost', ghost: true },
				{ role: 'robot', ghost: undefined },
				{ role: 'points', ghost: true },
			],
		},
	});
	const graph = { type: 'graph' as const, bindings: [{ entry: '/Arm/Angle', ghost: true }] };
	expect(() => createInputLayout({ kind: 'pane', widget: graph }, context)).toThrow("don't draw ghosts");
});

test("agents can't make a robot's part a ghost, or leave whether an unknown entry is one to be inferred", ({
	onTestFinished,
}) => {
	setRobotPartsSource(() => ({ Competition: [{ name: 'Arm', axis: 'pitch' }] }));
	onTestFinished(() => setRobotPartsSource(() => ({})));
	const field = (...bindings: { entry: string; ghost?: boolean }[]) =>
		createInputLayout(
			{ kind: 'pane', widget: { type: 'field', options: { view: '3d', robot: 'Competition' }, bindings } },
			context,
		);
	expect(() => field({ entry: '/Drive/Pose' }, { entry: '/Arm/Angle', ghost: true })).toThrow("can't be a ghost");
	expect(() => field({ entry: '/Missing', ghost: false })).toThrow('set its `role`');
	expect(() => field({ entry: '/Missing', ghost: true })).not.toThrow();
});

test('layouts with too many panes side by side are rejected', () => {
	const pane: LayoutInput = { kind: 'pane' };
	expect(() => createInputLayout(split([pane, pane, pane, pane, pane]), context)).toThrow('At most 4 panes');
	// Nested splits in the same direction count together
	expect(() => createInputLayout(split([pane, split([pane, pane]), split([pane, pane])]), context)).toThrow(
		'At most 4 panes',
	);
	expect(() => createInputLayout(split([pane, pane, pane, pane]), context)).not.toThrow();
});

test('an agent cannot create a widget with more than 30 bindings', () => {
	const bindings = Array.from({ length: 31 }, () => ({ entry: '/Arm/Angle' }));
	expect(() => createInputLayout({ kind: 'pane', widget: { type: 'graph', bindings } }, context)).toThrow(
		'up to 30 entries',
	);
});

test("bindings the user couldn't make are rejected", () => {
	const graph = getWidgetDefinition('graph')!;
	const field = getWidgetDefinition('field')!;
	expect(() => checkBinding(graph, '/Drive/Pose', undefined, entryOf)).toThrow("can't show `/Drive/Pose`");
	expect(() => checkBinding(field, '/Drive/Pose', 'path', entryOf)).toThrow('can be `robot`, `ghost`, `point`');
	expect(() => checkBinding(field, '/Drive/Pose', 'left', entryOf)).toThrow("isn't a role of Field widgets");
	expect(() => checkBinding(getWidgetDefinition('notepad')!, '/Arm/Angle', undefined, entryOf)).toThrow(
		"don't show entries",
	);
	// Entries missing from the source might fit once they're loaded
	expect(() => checkBinding(field, '/Missing/Path', 'path', entryOf)).not.toThrow();
	expect(() =>
		createInputLayout(
			{
				kind: 'pane',
				widget: { type: 'field', bindings: [{ entry: '/Vision/Tags' }, { entry: '/Drive/Pose', connectedFrom: [0] }] },
			},
			context,
		),
	).toThrow("can't be connected from `/Vision/Tags`");
});

function bindingProblems(layout: PaneNode, sourceOpen = true): (string[] | undefined)[] {
	const described = describeLayout(layout, context, sourceOpen, false);
	return described.kind === 'pane' && described.widget && 'bindings' in described.widget
		? (described.widget.bindings ?? []).map((binding) => binding.problems)
		: [];
}

test("dashboards point out bindings that won't show what was meant", () => {
	const layout: PaneNode = {
		kind: 'pane',
		id: 'pane',
		widget: {
			type: 'field',
			config: {
				bindings: [
					{ id: 'missing', name: '/Missing/Pose' },
					{ id: 'unaccepted', name: '/Arm/Angle' },
					{ id: 'misfit', name: '/Drive/Pose', role: 'path' },
					{ id: 'fine', name: '/Drive/Setpoint' },
				],
			},
		},
	};

	expect(bindingProblems(layout)).toEqual([
		["The entry isn't in the active source."],
		["Field widgets can't show double entries."],
		["`path` doesn't fit struct:Pose2d entries, so it's shown as `robot`."],
		undefined,
	]);
	// Without a source, every entry would be missing
	expect(bindingProblems(layout, false)[0]).toBeUndefined();
});

test('a field accepts a number only for a robot on it with a movable part', ({ onTestFinished }) => {
	setRobotPartsSource(() => ({ Competition: [{ name: 'Arm', axis: 'pitch' }], Practice: [{ name: 'Arm' }] }));
	onTestFinished(() => setRobotPartsSource(() => ({})));
	const angle = { entry: '/Arm/Angle' };
	const pose = { entry: '/Drive/Pose' };
	const field = (bindings: { entry: string; role?: string; robot?: string }[]) =>
		createInputLayout(
			{
				kind: 'pane',
				widget: { type: 'field', options: { view: '3d', robot: 'Competition' }, bindings },
			},
			context,
		);
	expect(() => field([angle])).toThrow("can't show `/Arm/Angle`");
	expect(() => field([{ ...pose, role: 'point' }, angle])).toThrow("can't show `/Arm/Angle`");
	expect(() => field([{ ...pose, robot: 'Practice' }, angle])).toThrow("can't show `/Arm/Angle`");
	expect(() => field([angle, pose])).not.toThrow();
});
