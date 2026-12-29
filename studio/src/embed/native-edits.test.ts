import { createPane, joinLayouts, maxPanesAlong, panes, splitPane } from '@doglog/dashboards/panes/layout';
import { createWidget, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { expect, test } from 'vite-plus/test';
import { createDashboard, getDoc, getDashboard } from '@/dashboards/dashboards';
import { changeDashboard } from './ios-dashboards';

const base = {
	id: '',
	action: '',
	pane: '',
	value: '',
	entries: [],
	target: '',
	previous: '',
	direction: 'row',
} as const;

test('changing widget type keeps the IDs, roles, colors, and pinned sources of compatible bindings', () => {
	const bindings = [
		{ id: 'q2', name: '/Speed', color: 3, pin: 'Q2.wpilog' },
		{ id: 'q3', name: '/Speed', hidden: true, pin: 'Q3.wpilog' },
		{ id: 'pose', name: '/Pose' },
		{ id: 'missing', name: '/Missing', role: 'right' },
	];
	const graph = { ...createPane(), widget: { type: 'graph', config: { bindings } } };
	const { id } = createDashboard('top', { layout: graph });
	const change = { ...base, id, pane: graph.id, action: 'widget', value: 'table', entries: ['/Speed', '/Missing'] };
	changeDashboard(change);
	const kept = [bindings[0], bindings[1], bindings[3]];
	expect(getDashboard(id)?.layout).toMatchObject({ widget: { type: 'table', config: { bindings: kept } } });
	changeDashboard({ ...change, value: 'value' });
	expect(getDashboard(id)?.layout).toMatchObject({ widget: { type: 'value', config: { bindings: [bindings[0]] } } });
	changeDashboard({ ...change, action: 'undo', entries: [] });
	changeDashboard({ ...change, action: 'undo', entries: [] });
	expect(getDashboard(id)?.layout).toEqual(graph);
});

test('viewer edits remove one binding of an entry, and move a binding between widgets in one undo step or not at all', () => {
	const bindings = [
		{ id: 'robot', name: '/Drive/Pose', role: 'robot' },
		{ id: 'ghost', name: '/Drive/Pose', role: 'ghost', color: 2 },
	];
	const field = { ...createPane(), widget: { type: 'field', config: { bindings } } };
	const table = { ...createPane(), widget: createWidget(widgetDefinitions.table, ['/A']) };
	const layout = splitPane(field, field.id, 'row', table);
	const { id } = createDashboard('top', { layout });
	const without = { type: 'field', config: { bindings: [bindings[0]] } };
	const removal = { pane: field.id, previous: JSON.stringify(field.widget), value: JSON.stringify(without) };
	const edit = { ...base, id, action: 'options', entries: [], changes: [removal] };
	changeDashboard(edit);
	expect(widgetBindings(panes(getDashboard(id)!.layout)[0]!.widget)).toEqual([bindings[0]]);
	changeDashboard({ ...edit, action: 'undo' });

	const moved = { type: 'table', config: { bindings: [...widgetBindings(table.widget), bindings[1]] } };
	const addition = { pane: table.id, previous: JSON.stringify(table.widget), value: JSON.stringify(moved) };
	const stale = { ...addition, previous: JSON.stringify(moved) };
	expect(() => changeDashboard({ ...edit, changes: [removal, stale] })).toThrow(/widget changed/u);
	expect(getDashboard(id)?.layout).toEqual(layout);
	changeDashboard({ ...edit, changes: [removal, addition] });
	expect(panes(getDashboard(id)!.layout).map(({ widget }) => widget)).toMatchObject([without, moved]);
	changeDashboard({ ...edit, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual(layout);
});

const arm = [
	{ name: '/Arm/Pose', widget: 'field', compatible: ['field', 'table'] },
	{ name: '/Arm/Angle', widget: 'graph', compatible: ['graph', 'table'] },
	{ name: '/Arm/Speed', widget: 'graph', compatible: ['graph', 'table'] },
];
const toggleArm = { ...base, action: 'toggleGroup', entries: [], group: arm, checked: true };
const boundNames = (id: string) =>
	panes(getDashboard(id)!.layout).map(({ widget }) =>
		[widget?.type].concat(widgetBindings(widget).map(({ name }) => name)),
	);

test('a group adds the entries its target accepts, and removes only its own', () => {
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/Voltage', '/Arm/Angle']) };
	const { id } = createDashboard('top', { layout: pane });
	const [voltage, angle] = widgetBindings(pane.widget);
	const input = { ...toggleArm, id, pane: pane.id };
	changeDashboard(input);
	const added = widgetBindings(panes(getDashboard(id)!.layout)[0]!.widget);
	expect(added).toMatchObject([voltage, angle, { name: '/Arm/Speed' }]);
	changeDashboard({ ...input, checked: false });
	expect(boundNames(id)).toEqual([['graph', '/Voltage']]);
	changeDashboard({ ...input, action: 'undo' });
	changeDashboard({ ...input, action: 'undo' });
	expect(getDashboard(id)?.layout).toEqual(pane);
});

test('a group without a usable target gets a new widget of its most common type', () => {
	const created = changeDashboard(toggleArm)!;
	expect(boundNames(created)).toEqual([['graph', '/Arm/Angle', '/Arm/Speed']]);
	changeDashboard({ ...toggleArm, id: created, action: 'undo' });
	expect(boundNames(created)).toEqual([[undefined]]);

	const full = { ...createPane(), widget: createWidget(widgetDefinitions.value, ['/Voltage']) };
	const { id } = createDashboard('top', { layout: full });
	changeDashboard({ ...toggleArm, id, pane: full.id });
	expect(boundNames(id)).toEqual([
		['value', '/Voltage'],
		['graph', '/Arm/Angle', '/Arm/Speed'],
	]);

	const empty = createDashboard();
	const large = Array.from({ length: 31 }, (_, i) => ({ ...arm[1]!, name: `/Arm/${i}` }));
	const input = { ...toggleArm, id: empty.id, pane: panes(empty.layout)[0]!.id, group: large };
	expect(() => changeDashboard(input)).toThrow(/up to 30 entries/u);
	expect(getDashboard(empty.id)?.layout).toEqual(empty.layout);
});

test('tuning a folder follows its future topics and reuses a tuning widget', () => {
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const { id } = createDashboard('top', { layout: pane });
	const input = { ...base, id, pane: pane.id, action: 'tuneFolder', value: '/Tunables/Arm', entries: [] };
	changeDashboard(input);
	changeDashboard({ ...input, value: '/Tunables/Drive' });
	changeDashboard({ ...input, value: '/Tunables/Drive' });
	expect(boundNames(id)).toEqual([
		['graph', '/A'],
		['tuning', '/Tunables/Arm/*', '/Tunables/Drive/*'],
	]);
	const first = changeDashboard({ ...input, id: '', pane: '' })!;
	expect(boundNames(first)).toEqual([['tuning', '/Tunables/Arm/*']]);
});

test.each(['row', 'column'] as const)('splitting a pane before it in a %s focuses the new pane', (direction) => {
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const { id } = createDashboard('top', { layout: pane });
	const split = { ...base, id, pane: pane.id, action: 'split', entries: [], direction };
	const added = changeDashboard({ ...split, before: true })!;
	expect(getDashboard(id)).toMatchObject({ layout: { direction }, focusedPaneId: added });
	expect(panes(getDashboard(id)!.layout).map((other) => other.id)).toEqual([added, pane.id]);
	const after = changeDashboard(split)!;
	expect(panes(getDashboard(id)!.layout).map((other) => other.id)).toEqual([added, pane.id, after]);
});

test('a checklist entry or group splits below a full row, and neither replaces a pane when both directions are full', () => {
	const target = { ...createPane(), widget: createWidget(widgetDefinitions.value, ['/B']) };
	const layout = joinLayouts([target, ...Array.from({ length: maxPanesAlong - 1 }, createPane)]);
	const { id } = createDashboard('top', { layout });
	const toggle = {
		...base,
		action: 'toggleEntry',
		checked: true,
		value: 'graph',
		entries: ['/A'],
		compatible: ['graph'],
	};
	const group = {
		...base,
		action: 'toggleGroup',
		entries: [],
		checked: true,
		group: [{ name: '/A', widget: 'graph', compatible: ['graph'] }],
	};
	let full = layout;
	for (let i = 1; i < maxPanesAlong; i++) {
		full = splitPane(full, target.id, 'column');
	}
	const blocked = createDashboard('top', { layout: full });
	for (const input of [toggle, group]) {
		changeDashboard({ ...input, id, pane: target.id });
		expect(getDashboard(id)?.layout).toMatchObject({
			kind: 'split',
			direction: 'row',
			children: [
				{
					kind: 'split',
					direction: 'column',
					children: [target, { widget: { type: 'graph' } }],
				},
				...panes(layout)
					.slice(1)
					.map((pane) => ({ id: pane.id })),
			],
		});
		changeDashboard({ ...base, id, action: 'undo', entries: [] });
		expect(getDashboard(id)?.layout).toEqual(layout);
		expect(() => changeDashboard({ ...input, id: blocked.id, pane: target.id })).toThrow(
			/another pane or .*new dashboard/u,
		);
		expect(getDashboard(blocked.id)?.layout).toEqual(full);
		expect(getDoc(blocked.id).canTravel('undo')).toBe(false);
	}
});
