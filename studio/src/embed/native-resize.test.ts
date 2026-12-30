import { expect, test, vi } from 'vite-plus/test';
import { createDashboard, getDashboard, idsStore } from '@/dashboards/dashboards';
import { resizedLayout } from '@/lib/mobile-layout';
import { createPane, joinLayouts, panes, resizeSplit, setPaneWidget, splitPane } from '@doglog/dashboards/panes/layout';
import { childSizes } from '@doglog/dashboards/panes/split-sizes';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import type { SplitResize } from '@/panes/layout-dividers';
import { changeDashboard } from './ios-dashboards';
import { dashboardRows } from './ios-sidebar';
import { viewerControls } from './ios-viewer';
import { resizeControls } from './native-resize';

function sizes(id: string) {
	const { layout } = getDashboard(id)!;
	return layout.kind === 'split' ? childSizes(layout).map((size) => Math.round(size * 100) / 100) : undefined;
}

test('a drag in the viewer saves to the original dashboard as one undo step, and undo shows in the viewer', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const layout = splitPane(left, left.id, 'row');
	const { id } = createDashboard('top', { layout });
	const splitId = getDashboard(id)!.layout.id;
	const show = vi.fn<() => void>();
	const viewer = viewerControls(show, vi.fn<() => void>());
	const save = vi.fn<() => void>();
	await viewer.show(getDashboard(id)!.layout, false, [], {}, save);
	// The apps keep the original in another page, so showing a copy replaces the open dashboards
	idsStore.set([id, 'viewer']);
	const change = (action: string, value = '', resizes: SplitResize[] = []) =>
		changeDashboard({
			id,
			action,
			value,
			resizes,
			pane: '',
			entries: [],
			target: '',
			previous: '',
			direction: 'row',
		});

	expect(resizeControls.dragDivider(splitId, 0, 0.6, 1000, 700)!.rects.map(({ width }) => width)).toEqual([0.6, 0.4]);
	expect(sizes('viewer')).toEqual([0.5, 0.5]);
	resizeControls.dragDivider(splitId, 0, 0.65, 1000, 700);
	const dropped = resizeControls.dropDivider(splitId, 0, 0.7, 1000, 700)!;
	expect(resizedLayout.get()).toBeUndefined();
	change('resize', '', dropped.resizes);
	expect([sizes(id), sizes('viewer')]).toEqual([
		[0.7, 0.3],
		[0.7, 0.3],
	]);

	change('undo');
	expect(sizes(id)).toEqual([0.5, 0.5]);
	expect(resizeControls.syncPanes(structuredClone(getDashboard(id)!.layout), null)).toBe(true);
	expect(sizes('viewer')).toEqual([0.5, 0.5]);
	// The widgets kept running, and nothing was saved back
	expect(show).toHaveBeenCalledTimes(1);
	expect(save).not.toHaveBeenCalled();

	const other = setPaneWidget(getDashboard(id)!.layout, left.id, createWidget(widgetDefinitions.field));
	expect(resizeControls.syncPanes(other, null)).toBe(false);

	change('lock', 'true');
	expect(() => change('resize', '', dropped.resizes)).toThrow('locked');
	expect(sizes(id)).toEqual([0.5, 0.5]);
});

test('balancing evens out nested panes as one undo step, and is only offered after a resize', () => {
	const nested = createPane();
	const column = splitPane(nested, nested.id, 'column');
	const even = joinLayouts([createPane(), column]);
	const layout = resizeSplit(resizeSplit(even, even.id, [0.7, 0.3]), column.id, [0.2, 0.8]);
	const { id } = createDashboard('top', { layout });
	const change = (action: string, value = '') =>
		changeDashboard({ id, action, value, pane: '', entries: [], target: '', previous: '', direction: 'row' });
	const balanced = () => dashboardRows().find((row) => row.id === id);

	expect(balanced()).toMatchObject({ balanced: false });
	change('balance');
	expect(getDashboard(id)!.layout).toEqual(even);
	expect(balanced()).toMatchObject({ balanced: true });
	change('undo');
	expect(getDashboard(id)!.layout).toEqual(layout);
	expect(balanced()).toMatchObject({ balanced: false });

	change('lock', 'true');
	expect(() => change('balance')).toThrow('locked');
	expect(getDashboard(id)!.layout).toEqual(layout);
});

test('zooming a pane keeps the saved layout, shows in the viewer without reloading it, and ends when a pane is split', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const { id } = createDashboard('top', { layout: splitPane(left, left.id, 'row') });
	const { layout } = getDashboard(id)!;
	const row = () => dashboardRows().find((other) => other.id === id);
	const right = panes(layout)[1]!.id;
	const change = (action: string, pane = left.id) =>
		changeDashboard({
			id,
			action,
			value: '',
			pane,
			entries: [],
			target: '',
			previous: '',
			direction: 'row',
		});
	const show = vi.fn<() => void>();
	await viewerControls(show, vi.fn<() => void>()).show(layout, false, [], {}, vi.fn<() => void>());
	idsStore.set([id, 'viewer']);

	change('zoom');
	expect(row()).toMatchObject({ zoomed: left.id, focus: left.id, layout: JSON.stringify(layout) });
	expect(resizeControls.syncPanes(layout, left.id)).toBe(true);
	expect(getDashboard('viewer')?.zoomedPaneId).toBe(left.id);
	expect(show).toHaveBeenCalledTimes(1);

	change('zoom');
	expect(row()).toMatchObject({ zoomed: undefined });
	resizeControls.syncPanes(layout, null);
	expect(getDashboard('viewer')?.zoomedPaneId).toBeUndefined();

	change('select', right);
	expect(row()).toMatchObject({ zoomed: undefined, focus: right });
	change('zoom');
	change('select', right);
	expect(row()).toMatchObject({ zoomed: right, focus: right });
	// The phone layout ignores the zoom, so moving between its panes keeps it
	change('focus');
	expect(row()).toMatchObject({ zoomed: right, focus: left.id });
	change('split');
	expect(row()).toMatchObject({ zoomed: undefined });
});

test('the viewer opens with the saved zoom, and without one for dashboards that have none', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const layout = splitPane(left, left.id, 'row');
	const viewer = viewerControls(vi.fn<() => void>(), vi.fn<() => void>());
	await viewer.show(layout, false, [], {}, vi.fn<() => void>(), null, left.id);
	expect(getDashboard('viewer')?.zoomedPaneId).toBe(left.id);
	await viewer.show(layout, false, [], {}, vi.fn<() => void>(), null, null);
	expect(getDashboard('viewer')?.zoomedPaneId).toBeUndefined();
});
