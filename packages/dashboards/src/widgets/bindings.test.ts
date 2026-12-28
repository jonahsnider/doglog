import { expect, test } from 'vite-plus/test';
import {
	addEntries,
	changeWidgetType,
	WidgetEntryLimitError,
	type Binding,
	connectBindings,
	disconnectBindings,
	dropEntry,
	removeBinding,
	resolveBindings,
	setBindingGhost,
	setBindingRole,
	setBoundEntries,
	widgetBindings,
} from './bindings.ts';
import { type EntryInfo, getEntryKind } from '../data/entry-kind.ts';
import { createPane, findPane, type PaneNode } from '../panes/layout.ts';
import { getWidgetDefinition } from './definitions.ts';
import type { WidgetDefinition } from './widget-definition.ts';

const table = (...bindings: Binding[]) => ({ type: 'table', config: { bindings } });

const names = (layout: PaneNode, paneId: string) =>
	widgetBindings(findPane(layout, paneId)?.widget).map((binding) => binding.name);

function twoPanes(first: Binding[], second: Binding[]) {
	const left = { ...createPane(), widget: table(...first) };
	const right = { ...createPane(), widget: table(...second) };
	const layout: PaneNode = { kind: 'split', id: 'split', direction: 'row', children: [left, right] };
	return { layout, left: left.id, right: right.id };
}

const a = { id: 'a', name: '/a' };
const b = { id: 'b', name: '/b' };
const c = { id: 'c', name: '/c' };

test("dropping a binding onto another in its widget takes that binding's position", () => {
	const { layout, left } = twoPanes([a, b, c], []);
	const drop = (binding: Binding, index: number) =>
		names(
			dropEntry(layout, { name: binding.name, from: { paneId: left, bindingId: binding.id } }, { paneId: left, index }),
			left,
		);

	expect(drop(a, 2)).toEqual(['/b', '/c', '/a']);
	expect(drop(c, 0)).toEqual(['/c', '/a', '/b']);
	expect(drop(b, 1)).toEqual(['/a', '/b', '/c']);
});

test('dropping a binding from another pane moves it with its role', () => {
	const ghost = { id: 'ghost', name: '/a', role: 'ghost' };
	const { layout, left, right } = twoPanes([ghost, b], [c]);

	const moved = dropEntry(
		layout,
		{ name: '/a', from: { paneId: left, bindingId: 'ghost' } },
		{ paneId: right, index: 0 },
	);

	expect(names(moved, left)).toEqual(['/b']);
	expect(widgetBindings(findPane(moved, right)?.widget)).toEqual([ghost, c]);
});

test('dropping on a part of a widget with a role gives the entry that role', () => {
	const { layout, left } = twoPanes([a, b], []);

	const moved = dropEntry(
		layout,
		{ name: '/b', from: { paneId: left, bindingId: 'b' } },
		{ paneId: left, role: 'right' },
	);
	expect(widgetBindings(findPane(moved, left)?.widget)).toEqual([a, { ...b, role: 'right' }]);

	const added = dropEntry(layout, { name: '/c' }, { paneId: left, index: 0, role: 'bands' });
	expect(widgetBindings(findPane(added, left)?.widget)[0]).toMatchObject({ name: '/c', role: 'bands' });
});

test('an entry the widget already shows can be dropped again', () => {
	const { layout, left, right } = twoPanes([a], [a]);

	expect(names(dropEntry(layout, { name: '/a' }, { paneId: right }), right)).toEqual(['/a', '/a']);
	const moved = dropEntry(layout, { name: '/a', from: { paneId: left, bindingId: 'a' } }, { paneId: right });
	expect(names(moved, left)).toEqual([]);
});

test('entries dropped on an empty pane stay where they are', () => {
	const leftPane = { ...createPane(), widget: table(a) };
	const emptyPane = createPane();
	const empty: PaneNode = { kind: 'split', id: 'split', direction: 'row', children: [leftPane, emptyPane] };

	expect(
		dropEntry(empty, { name: '/a', from: { paneId: leftPane.id, bindingId: 'a' } }, { paneId: emptyPane.id }),
	).toBe(empty);
});

test('adding entries skips ones the widget already shows', () => {
	const { layout, left } = twoPanes([a], []);

	expect(addEntries(layout, left, ['/a'])).toBe(layout);
	expect(names(addEntries(layout, left, ['/a', '/b']), left)).toEqual(['/a', '/b']);
});

test('Tuning infers array rows and rejects logged copies and robust topics', () => {
	const tuning = getWidgetDefinition('tuning')!;
	const name = '/Tunables/Shooter/Map';
	const bindings = [
		{ id: 'map', name },
		{ id: 'copy', name: '/DashboardInputs' + name },
		{ id: 'robust', name: '/Tunables/Other' },
	];
	const resolved = resolveBindings(tuning, bindings, (path) => ({
		name: path,
		kind: 'number[]',
		type: 'double[]',
		metadata: { tupleSize: 2, robust: path === '/Tunables/Other' },
	}));
	expect(resolved.map((binding) => binding.role?.id)).toEqual(['pairs', undefined, undefined]);
	expect(resolved.slice(1).every((binding) => binding.entry === undefined)).toBe(true);
});

test('the tuning pane accepts a group of more than 30 tunables and further drops', () => {
	const pane = { ...createPane(), widget: { type: 'tuning', config: { bindings: [] } } };
	const group = Array.from({ length: 40 }, (_, index) => `/Tunables/Arm/state${index}`);
	const added = addEntries(pane, pane.id, group);
	const extra = '/Tunables/Elevator/kP';
	const dropped = dropEntry(added, { name: extra }, { paneId: pane.id });

	expect(names(dropped, pane.id)).toEqual([...group, extra]);
});

test('a group must fit after counting hidden and repeated bindings and skipping names already bound', () => {
	const { layout, left } = twoPanes(
		Array.from({ length: 29 }, (_, index) => ({ id: String(index), name: '/a', hidden: true })),
		[],
	);

	expect(() => addEntries(layout, left, ['/a', '/b', '/c'])).toThrow('up to 30 entries');
	const filled = addEntries(layout, left, ['/a', '/b', '/b']);
	expect(names(filled, left)).toEqual([...names(layout, left), '/b']);
});

test('a full widget rejects incoming drops but still lets its entries be reordered', () => {
	const filled = Array.from({ length: 30 }, (_, index) => ({ id: `e${index}`, name: `/e${index}` }));
	const { layout, left, right } = twoPanes([a], filled);
	const from = { paneId: left, bindingId: a.id };

	expect(() => dropEntry(layout, { name: a.name, from }, { paneId: right })).toThrow('up to 30 entries');
	expect(names(layout, left)).toEqual([a.name]);
	const reordered = dropEntry(
		layout,
		{ name: '/e0', from: { paneId: right, bindingId: 'e0' } },
		{ paneId: right, index: 2 },
	);
	expect(names(reordered, right)).toEqual(['/e1', '/e2', '/e0', ...filled.slice(3).map(({ name }) => name)]);
});

test('setting the bound entries removes every binding of the others', () => {
	const { layout, left } = twoPanes([a, b, { id: 'a2', name: '/a' }], []);

	expect(names(setBoundEntries(layout, left, ['/b', '/c']), left)).toEqual(['/b', '/c']);
	expect(names(setBoundEntries(layout, left, ['/a']), left)).toEqual(['/a', '/a']);
});

const pose: EntryInfo = {
	name: '/pose',
	type: 'struct:Pose2d',
	kind: getEntryKind('struct:Pose2d'),
	metadata: {},
};
const robotType: WidgetDefinition = {
	id: 'robots',
	name: 'Robots',
	accepts: ['struct'],
	roles: () => [
		{ id: 'robot', label: 'Robot' },
		{ id: 'ghost', label: 'Ghost' },
	],
};
const roles = (...bindings: Binding[]) =>
	resolveBindings(robotType, bindings, (name) => (name === pose.name ? pose : undefined)).map(
		(binding) => binding.role?.id,
	);

test('another binding of an entry infers a role the others do not have', () => {
	expect(roles({ id: '1', name: '/pose' }, { id: '2', name: '/pose' })).toEqual(['robot', 'ghost']);
	// Picked roles are taken first, even by later bindings
	expect(roles({ id: '1', name: '/pose' }, { id: '2', name: '/pose', role: 'robot' })).toEqual(['ghost', 'robot']);
	// Hidden bindings keep their role
	expect(roles({ id: '1', name: '/pose', hidden: true }, { id: '2', name: '/pose' })).toEqual(['robot', 'ghost']);
	// Once every role is taken, the inferred one is used again
	expect(roles(...['1', '2', '3'].map((id) => ({ id, name: '/pose' })))).toEqual(['robot', 'ghost', 'robot']);
});

const numberEntry = (name: string): EntryInfo => ({
	name,
	type: 'double',
	kind: 'number',
	metadata: {},
});

test("another binding of a part's entry moves the same part, not another part", () => {
	const robot = getWidgetDefinition('robot')!;
	const parts = [
		{ name: 'Hood', entry: '/hood', axis: 'pitch' as const },
		{ name: 'Intake', entry: '/deploy', axis: 'x' as const },
	];
	const bindings = ['/hood', '/hood', '/deploy', '/other'].map((name, index) => ({ id: `${index}`, name }));

	expect(resolveBindings(robot, bindings, numberEntry, undefined, parts).map(({ role }) => role?.id)).toEqual([
		'part:Hood',
		'part:Hood',
		'part:Intake',
		'none',
	]);
});

test("a picked role that doesn't fit is ignored", () => {
	expect(roles({ id: '1', name: '/pose', role: 'path' })).toEqual(['robot']);
});

const labels = (type: WidgetDefinition, ...bindings: Binding[]) =>
	resolveBindings(type, bindings, () => pose).map((binding) => binding.roleLabel);

test('roles are labeled when there is a choice or the entry is bound more than once', () => {
	const singleRole: WidgetDefinition = { ...robotType, roles: () => [{ id: 'robot', label: 'Robot' }] };

	expect(labels(robotType, a)).toEqual(['Robot']);
	expect(labels(singleRole, a)).toEqual([undefined]);
	expect(labels(singleRole, a, { id: 'a2', name: '/a' })).toEqual(['Robot', 'Robot']);
});

const field = getWidgetDefinition('field')!;
const fieldEntries = new Map<string, EntryInfo>(
	(
		[
			['/pose', 'struct:Pose2d'],
			['/setpoint', 'struct:Pose2d'],
			['/tags', 'struct:Pose3d[]'],
			['/path', 'struct:Pose2d[]'],
		] as const
	).map(([name, type]) => [name, { name, type, kind: getEntryKind(type), metadata: {} }]),
);
const resolveField = (...bindings: Binding[]) => resolveBindings(field, bindings, (name) => fieldEntries.get(name));

test('the first pose on the field is a robot and later ones are ghosts', () => {
	expect(
		resolveField(
			{ id: '1', name: '/tags' },
			{ id: '2', name: '/pose', hidden: true },
			{ id: '3', name: '/setpoint' },
		).map((binding) => binding.role?.id),
	).toEqual(['points', 'robot', 'ghost']);
});

test('anything drawn on the field can be a ghost, saved so older versions still draw ghost robots', () => {
	const pane = { ...createPane(), widget: { type: 'field', config: { bindings: [{ id: '1', name: '/pose' }] } } };
	const shown = (layout: PaneNode) => resolveField(...widgetBindings(findPane(layout, pane.id)?.widget))[0]!;
	const saved = (layout: PaneNode) => widgetBindings(findPane(layout, pane.id)?.widget)[0];

	const robot = setBindingGhost(pane, pane.id, '1', 'robot', true);
	expect(saved(robot)).toEqual({ id: '1', name: '/pose', role: 'ghost' });
	expect(shown(robot)).toMatchObject({ ghost: true, roleLabel: 'Ghost robot' });
	expect(saved(setBindingGhost(robot, pane.id, '1', 'ghost', false))?.role).toBe('robot');

	const point = setBindingGhost(setBindingRole(robot, pane.id, '1', 'point'), pane.id, '1', 'point', true);
	expect(shown(point)).toMatchObject({ role: { id: 'point' }, ghost: true, roleLabel: 'Ghost point' });
	expect(shown(setBindingRole(point, pane.id, '1', 'fuel'))).toMatchObject({ role: { id: 'fuel' }, ghost: true });
	expect(shown(setBindingRole(point, pane.id, '1', 'robot'))).toMatchObject({ role: { id: 'robot' }, ghost: false });

	// Saved before its role was known, ex. by an agent without a log open
	expect(resolveField({ id: '1', name: '/pose', ghost: true })[0]).toMatchObject({
		role: { id: 'ghost' },
		ghost: true,
	});
});

test('binding a translation twice never infers a game piece', () => {
	const entry = { name: '/target', type: 'struct:Translation2d', kind: 'struct', metadata: {} } as const;
	const bindings = ['a', 'b'].map((id) => ({ id, name: entry.name }));
	expect(resolveBindings(field, bindings, () => entry).map((binding) => binding.role?.id)).toEqual(['point', 'point']);
});

test('only single positions are drawn from', () => {
	const tags = resolveField(
		{ id: 'p', name: '/pose' },
		{ id: 'path', name: '/path' },
		{ id: 't', name: '/tags', sources: ['p', 'path', 'gone'] },
	)[2]!;
	expect(tags.sources.map((source) => source.id)).toEqual(['p']);
});

test('connecting skips bindings that are already connected either way', () => {
	const { layout, left } = twoPanes([a, b], []);
	const connected = connectBindings(layout, left, 'a', 'b');

	expect(widgetBindings(findPane(connected, left)?.widget)[1]?.sources).toEqual(['a']);
	expect(connectBindings(connected, left, 'a', 'b')).toBe(connected);
	expect(connectBindings(connected, left, 'b', 'a')).toBe(connected);
	expect(connectBindings(layout, left, 'a', 'a')).toBe(layout);
	expect(
		widgetBindings(findPane(disconnectBindings(connected, left, 'a', 'b'), left)?.widget)[1]?.sources,
	).toBeUndefined();
});

const sources = (layout: PaneNode, paneId: string) =>
	widgetBindings(findPane(layout, paneId)?.widget).map((binding) => binding.sources);

test('connections are removed with either end', () => {
	const { layout, left, right } = twoPanes([a, { ...b, sources: ['a'] }, { ...c, sources: ['b'] }], []);

	expect(sources(removeBinding(layout, left, 'a'), left)).toEqual([undefined, ['b']]);
	// Moved bindings are connected to bindings in the widget they came from
	const moved = dropEntry(layout, { name: '/b', from: { paneId: left, bindingId: 'b' } }, { paneId: right });
	expect(sources(moved, left)).toEqual([undefined, undefined]);
	expect(sources(moved, right)).toEqual([undefined]);
});

test('switching to Value keeps the first compatible entry and rejects moving another into the full pane', () => {
	const { layout, left, right } = twoPanes([a, b], [c]);
	const changed = changeWidgetType(layout, left, getWidgetDefinition('value')!, (name) => ({
		name,
		metadata: {},
		type: name === a.name ? 'double[]' : 'string',
		kind: name === a.name ? 'number[]' : 'string',
	}));
	expect(names(changed, left)).toEqual(['/b']);
	expect(() =>
		dropEntry(changed, { name: c.name, from: { paneId: right, bindingId: c.id } }, { paneId: left }),
	).toThrow(WidgetEntryLimitError);
	expect(names(changed, right)).toEqual(['/c']);
});

test('a single role honors a later pick and leaves excess entries unassigned', () => {
	const type: WidgetDefinition = {
		id: 'example/meter',
		name: 'Meter',
		accepts: ['number'],
		roles: () => [{ id: 'reading', label: 'Reading', single: true }],
	};
	const resolved = resolveBindings(type, [a, { ...b, role: 'reading' }, c], (name) => ({
		name,
		type: 'double',
		kind: 'number',
		metadata: {},
	}));
	expect(resolved.map(({ role }) => role?.id)).toEqual([undefined, 'reading', undefined]);
});
