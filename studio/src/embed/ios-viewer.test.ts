// oxlint-disable landmines/no-test-doubles -- Node has no native app to show the options
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { InlineShortcut } from '@/components/shortcut';
import { expect, test, vi } from 'vite-plus/test';
import { getDashboard, updateDashboard } from '@/dashboards/dashboards';
import { createPane, panes, setPaneWidget, splitPane, type Widget } from '@doglog/dashboards/panes/layout';
import { createWidget, dropEntry, toggleBindingHidden, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { setWidgetOption } from '@doglog/dashboards/widgets/options';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { showNativeOptions } from '@/panes/native-options-sheet';
import { widgetOptionsPane } from '@/panes/widget-options-handle';
import { keyboardHints, nativePaneIndex } from '@/lib/mobile-layout';
import { viewerControls } from './ios-viewer';

const hint = () => renderToStaticMarkup(createElement(InlineShortcut, { hotkey: 'M' }));

test('widget hints follow the native keyboard connection', ({ onTestFinished }) => {
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	const previous = keyboardHints.get();
	onTestFinished(() => keyboardHints.set(previous));
	viewer.setKeyboardConnected(false);
	expect(hint()).toBe('');
	viewer.setKeyboardConnected(true);
	expect(hint()).toContain('>M</kbd>');
	viewer.setKeyboardConnected(false);
	expect(hint()).toBe('');
});

const shownWidget = () => panes(getDashboard('viewer')!.layout)[0]!.widget!;

const parse = (json: string): unknown => JSON.parse(json);

test('edits in a split viewer send the previous widgets of only the changed panes, together', async () => {
	const left = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/A']) };
	const right = { ...createPane(), widget: createWidget(widgetDefinitions.graph, ['/B']) };
	const layout = splitPane(left, left.id, 'row', right);
	const changes: unknown[] = [];
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	await viewer.show(layout, false, [], {}, (edits) => {
		changes.push(edits.map(({ pane, previous, value }) => [pane, parse(previous), parse(value)]));
	});
	const widget = createWidget(widgetDefinitions.graph, ['/C']);
	updateDashboard('viewer', (dashboard) => ({
		...dashboard,
		layout: setPaneWidget(dashboard.layout, right.id, widget),
	}));
	expect(changes).toEqual([[[right.id, right.widget, widget]]]);
	const [binding] = widgetBindings(widget);
	updateDashboard('viewer', (dashboard) => ({
		...dashboard,
		layout: dropEntry(
			dashboard.layout,
			{ name: binding!.name, from: { paneId: right.id, bindingId: binding!.id } },
			{ paneId: left.id },
		),
	}));
	// Moving a binding edits both widgets, which have to be saved together
	expect(changes[1]).toMatchObject([
		[left.id, left.widget, { config: { bindings: [{ name: '/A' }, binding] } }],
		[right.id, widget, { config: { bindings: [] } }],
	]);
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

test('dragging a native slider saves the widget once, when it ends', async ({ onTestFinished }) => {
	vi.stubGlobal('webkit', { messageHandlers: {} });
	onTestFinished(() => {
		vi.unstubAllGlobals();
	});
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.field, []) };
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	const save = vi.fn<(changes: { previous: string; value: string }[]) => void>();
	await viewer.show(pane, false, [], {}, save);
	const shown = (value: unknown) =>
		updateDashboard('viewer', (d) => ({ ...d, layout: setWidgetOption(d.layout, pane.id, 'fov', String(value)) }));
	const fov = { id: 'fov', label: 'Field of view', kind: 'value', schema: {}, value: 45 } as const;
	showNativeOptions({
		pane: pane.id,
		note: undefined,
		anchor: undefined,
		sections: [
			{
				controls: [
					{
						...fov,
						set(value) {
							shown(value);
							return undefined;
						},
					},
				],
			},
		],
	});
	await viewer.setWidgetOption(pane.id, 'fov', 60, true);
	await viewer.setWidgetOption(pane.id, 'fov', 70, true);
	expect(save).not.toHaveBeenCalled();
	// Lets go on the value it already previews
	await viewer.setWidgetOption(pane.id, 'fov', 70);
	expect(save).toHaveBeenCalledOnce();
	const [change] = save.mock.calls[0]![0];
	expect(parse(change!.previous)).toEqual(pane.widget);
	expect(parse(change!.value)).toMatchObject({ config: { options: { fov: '70' } } });
	await expect(viewer.setWidgetOption('other', 'fov', 50)).rejects.toThrow('This widget changed');
	// A text field submits while the app's sheet closes, which can be after the viewer heard about it
	viewer.toggleWidgetOptions();
	viewer.closeWidgetOptions(pane.id);
	await viewer.setWidgetOption(pane.id, 'fov', 80);
	expect(shownWidget()).toMatchObject({ config: { options: { fov: '80' } } });
});

test('an earlier save shown again keeps the edits made since, until they are undone', async () => {
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.leds, []) };
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	const saves: { previous: string; value: string }[] = [];
	const show = (widget: Widget) =>
		viewer.show({ ...pane, widget }, false, [], {}, (changes) => {
			saves.push(...changes);
		});
	const set = (columns: string) =>
		updateDashboard('viewer', (d) => ({ ...d, layout: setWidgetOption(d.layout, pane.id, 'columns', columns) }));
	await show(pane.widget);
	set('11');
	const first = shownWidget();
	set('12');
	const second = shownWidget();
	await show(first);
	expect(shownWidget()).toEqual(second);
	set('13');
	// Each edit starts from the one before it, or the app rejects it
	expect(saves.map(({ previous }) => parse(previous))).toEqual([pane.widget, first, second]);
	await show(second);
	await show(shownWidget());
	await show(second);
	expect(shownWidget()).toEqual(second);
});
