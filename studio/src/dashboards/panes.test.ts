import { expect, test } from 'vite-plus/test';
import { createDashboard, deleteDashboard, getDashboard, undoDashboard } from '@/dashboards/dashboards';
import { dropDashboardEntry } from '@/dashboards/entry-drop';
import { splitDashboardPane } from '@/dashboards/panes';
import { DataSet } from '@/data/data-set';
import { setActiveData } from '@/data/data-store';
import { groupEntries } from '@/entries/edited-widget';
import { buildEntryTree, entryTreeView } from '@/entries/tree';
import { createPane, findPane, paneIds, splitPane } from '@doglog/dashboards/panes/layout';
import { createWidget, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { getWidgetType } from '@/widgets/registry';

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
