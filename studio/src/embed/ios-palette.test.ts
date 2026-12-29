// oxlint-disable landmines/no-test-doubles -- Node has no DOM to find the pane's own menu items in.
import { expect, test, vi } from 'vite-plus/test';
import { getDashboard } from '@/dashboards/dashboards';
import { createPane } from '@doglog/dashboards/panes/layout';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { paletteControls } from './ios-palette';
import { viewerControls } from './ios-viewer';

test('native palettes list and set the shown widget’s options unless the dashboard is locked', async ({
	onTestFinished,
}) => {
	vi.stubGlobal('document', { querySelector: () => null });
	vi.stubGlobal('CSS', { escape: String });
	onTestFinished(() => void vi.unstubAllGlobals());
	const pane = { ...createPane(), widget: createWidget(widgetDefinitions.field, ['/Pose']) };
	const viewer = viewerControls(vi.fn(), vi.fn<() => void>());
	await viewer.show(pane, false, [], {}, vi.fn<() => void>());
	const orientation = () => paletteControls.widgetCommands(pane.id).find((command) => command.label === 'Orientation');
	const choice = orientation()!.items!.find((item) => item.label === 'Red left')!;
	paletteControls.runWidgetCommand(pane.id, choice.id);
	expect(orientation()).toMatchObject({ detail: 'Red left' });
	expect(
		orientation()!
			.items!.filter((item) => item.checked)
			.map((item) => item.label),
	).toEqual(['Red left']);
	const shown = getDashboard('viewer')!.layout;

	await viewer.show(shown, true, [], {}, vi.fn<() => void>());
	expect(paletteControls.widgetCommands(pane.id).map((command) => command.label)).toEqual(['Widget options']);
	expect(() => paletteControls.runWidgetCommand(pane.id, choice.id)).toThrow('This widget changed');
	expect(paletteControls.widgetCommands('closed')).toEqual([]);
});
