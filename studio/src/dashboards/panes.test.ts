import { expect, test } from 'vite-plus/test';
import {
	createDashboard,
	deleteDashboard,
	getDashboard,
	reopenClosedDashboards,
	undoDashboard,
} from '@/dashboards/dashboards';
import { dropDashboardEntry } from '@/dashboards/entry-drop';
import { splitDashboards, combineDashboards, splitDashboardPane, updateLayout } from '@/dashboards/panes';
import { DataSet } from '@/data/data-set';
import { setActiveData } from '@/data/data-store';
import { groupEntries } from '@/entries/edited-widget';
import { buildEntryTree, entryTreeView } from '@/entries/tree';
import { createPane, findPane, paneIds, panes, setPaneWidget, splitPane } from '@doglog/dashboards/panes/layout';
import { createWidget, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { getWidgetType } from '@/widgets/registry';

test('splitting preserves unchanged widgets even when a pane moves, and editing replaces its widget', async ({
	onTestFinished,
}) => {
	const widget = { type: 'graph', config: { bindings: [{ id: 'angle', name: '/Angle' }] } };
	const first = createPane();
	const second = { ...createPane(), widget };
	const { id } = createDashboard('top', { layout: splitPane(first, first.id, 'row', second) });
	onTestFinished(() => deleteDashboard(id));
	const current = () => findPane(getDashboard(id)!.layout, second.id)!.widget;
	const before = current();
	expect(before).toMatchObject(widget);
	splitDashboardPane(id, first.id, 'row');
	await Promise.resolve();
	expect(current()).toBe(before);
	const changed = { type: 'graph', config: { bindings: [{ id: 'angle', name: '/Speed' }] } };
	updateLayout(id, (layout) => setPaneWidget(layout, second.id, changed));
	await Promise.resolve();
	expect(current()).toMatchObject(changed);
	expect(before).toMatchObject(widget);
});

test.for(['column', 'row'] as const)(
	'a split cannot add a fifth pane to a %s',
	async (direction, { onTestFinished }) => {
		const pane = createPane();
		const layout = splitPane(splitPane(pane, pane.id, direction), pane.id, direction);
		const { id } = createDashboard('top', { layout });
		onTestFinished(() => deleteDashboard(id));

		splitDashboardPane(id, pane.id, direction);
		await Promise.resolve();
		const full = getDashboard(id)!;
		expect(paneIds(full.layout)).toHaveLength(4);

		splitDashboardPane(id, pane.id, direction);
		await Promise.resolve();
		expect(getDashboard(id)).toEqual(full);
	},
);

test('dropping a collapsed group adds only new compatible entries in one undo step', async ({ onTestFinished }) => {
	const data = new DataSet(() => {});
	data.addEntry('/Arm/Angle', 'double');
	data.addEntry('/Arm/Enabled', 'boolean');
	data.addEntry('/Arm/Raw', 'protobuf');
	data.addEntry('/Arm/Wrist/Angle', 'double');
	data.addEntry('/Other', 'double');
	setActiveData(data);

	const pane = { ...createPane(), widget: createWidget(getWidgetType('graph')!, ['/Arm/Angle']) };
	const { id } = createDashboard('top', { layout: pane });
	onTestFinished(() => {
		deleteDashboard(id);
		setActiveData(undefined);
	});
	const view = entryTreeView(buildEntryTree(data.snapshot.list), [], '');
	const group = groupEntries(view.items).get('/Arm');
	const bound = () => widgetBindings(findPane(getDashboard(id)!.layout, pane.id)?.widget).map(({ name }) => name);

	dropDashboardEntry(id, { name: '/Arm', group }, { paneId: pane.id });
	await Promise.resolve();
	expect(bound()).toEqual(['/Arm/Angle', '/Arm/Enabled', '/Arm/Wrist/Angle']);

	undoDashboard(id);
	await Promise.resolve();
	expect(bound()).toEqual(['/Arm/Angle']);
});

test('dropping a group on an empty pane shows the default widget of most of its entries', async ({
	onTestFinished,
}) => {
	const data = new DataSet(() => {});
	data.addEntry('/Arm/Aliases', 'string[]');
	data.addEntry('/Arm/Angle', 'double');
	data.addEntry('/Arm/Enabled', 'boolean');
	setActiveData(data);

	const pane = createPane();
	const { id } = createDashboard('top', { layout: pane });
	onTestFinished(() => {
		deleteDashboard(id);
		setActiveData(undefined);
	});
	const view = entryTreeView(buildEntryTree(data.snapshot.list), [], '');
	const group = groupEntries(view.items).get('/Arm')!;
	// The table the first entry would be shown in isn't what most of them would be
	expect(group[0]?.name).toBe('/Arm/Aliases');

	dropDashboardEntry(id, { name: '/Arm', group }, { paneId: pane.id });
	await Promise.resolve();
	const widget = findPane(getDashboard(id)!.layout, pane.id)?.widget;
	expect(widget?.type).toBe('graph');
	expect(widgetBindings(widget).map(({ name }) => name)).toEqual(['/Arm/Angle', '/Arm/Enabled']);
});

test.for([
	{ side: 'left', focus: 0 },
	{ side: 'right', focus: 2 },
] as const)(
	'reopening and combining a dashboard again on the $side keeps both panes editable',
	async ({ side, focus }, { onTestFinished }) => {
		const first = createDashboard();
		const second = createDashboard('top', {
			layout: { ...createPane(), widget: createWidget(getWidgetType('graph')!, ['/Angle']) },
		});
		onTestFinished(() => {
			deleteDashboard(first.id);
			deleteDashboard(second.id);
		});
		splitDashboards([first.id, second.id]);
		await Promise.resolve();
		expect(reopenClosedDashboards()?.id).toBe(second.id);
		combineDashboards(first.id, second.id, side);
		await Promise.resolve();
		const result = getDashboard(first.id)!;
		const ids = paneIds(result.layout);
		expect(new Set(ids).size).toBe(3);
		expect(result.focusedPaneId).toBe(ids[focus]);
		const bindings = panes(result.layout).flatMap((pane) => widgetBindings(pane.widget));
		expect(bindings.map((binding) => binding.name)).toEqual(['/Angle', '/Angle']);
		expect(new Set(bindings.map((binding) => binding.id)).size).toBe(2);
	},
);
