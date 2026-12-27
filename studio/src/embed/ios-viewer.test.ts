import { expect, test, vi } from 'vite-plus/test';
import { updateDashboard } from '@/dashboards/dashboards';
import { createPane, setPaneWidget, splitPane } from '@doglog/dashboards/panes/layout';
import { createWidget, toggleBindingHidden, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { widgetOptionsPane } from '@/panes/widget-options-handle';
import { nativePaneIndex } from '@/lib/mobile-layout';
import { viewerControls } from './ios-viewer';

test('edits in a split viewer send the previous widget for the changed pane only', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const right = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/B']) };
	const layout = splitPane(left, left.id, 'row', right);
	const changes: unknown[] = [];
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	await viewer.show(layout, false, [], {}, (key, before, after) => {
		changes.push([key, JSON.parse(before), JSON.parse(after)]);
	});
	const widget = createWidget(widgetDefinitions.graph, ['/C']);
	updateDashboard('viewer', (dashboard) => ({
		...dashboard,
		layout: setPaneWidget(dashboard.layout, right.id, widget),
	}));
	expect(changes).toEqual([[right.id, right.widget, widget]]);
});

test('native widget options follow the displayed pane and close when its layout changes', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const right = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/B']) };
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	await viewer.show(left, false, [], {}, vi.fn<() => void>());
	viewer.toggleWidgetOptions();
	expect(widgetOptionsPane.get()).toBe(left.id);
	viewer.toggleWidgetOptions();
	expect(widgetOptionsPane.get()).toBeUndefined();
	viewer.toggleWidgetOptions();
	const edited = { ...left, widget: { ...left.widget, options: { angleWrap: 'positive' } } };
	await viewer.show(edited, false, [], {}, vi.fn<() => void>());
	expect(widgetOptionsPane.get()).toBe(left.id);
	await viewer.show(right, true, [], {}, vi.fn<() => void>());
	expect(widgetOptionsPane.get()).toBeUndefined();
	viewer.toggleWidgetOptions();
	expect(widgetOptionsPane.get()).toBe(right.id);
	await viewer.show(splitPane(left, left.id, 'row', right), false, [], {}, vi.fn<() => void>());
	viewer.toggleWidgetOptions();
	expect(widgetOptionsPane.get()).toBeUndefined();
	nativePaneIndex.set(1);
	viewer.toggleWidgetOptions();
	expect(widgetOptionsPane.get()).toBe(right.id);
	await viewer.show(splitPane(left, left.id, 'row', right), false, [], {}, vi.fn<() => void>());
	expect(widgetOptionsPane.get()).toBeUndefined();
});

test('overlapping native loads save each locked field visibility change only once', async () => {
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.field, ['/Pose']) };
	const binding = widgetBindings(pane.widget)[0]!;
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	const stale = vi.fn<() => void>();
	const save = vi.fn<() => void>();
	await Promise.all([viewer.show(pane, true, [], {}, stale), viewer.show(pane, true, [], {}, save)]);
	for (const count of [1, 2]) {
		updateDashboard('viewer', (d) => ({ ...d, layout: toggleBindingHidden(d.layout, pane.id, binding.id) }));
		expect(save).toHaveBeenCalledTimes(count);
		expect(stale).not.toHaveBeenCalled();
	}
});
