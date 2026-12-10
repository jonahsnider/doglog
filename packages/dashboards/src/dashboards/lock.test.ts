import { expect, test } from 'vite-plus/test';
import { changesLockedParts } from './lock.ts';
import { createPane, setPaneWidget, splitPane } from '../panes/layout.ts';
import { toggleBindingHidden } from '../widgets/bindings.ts';
import { setWidgetOption } from '../widgets/options.ts';

const graph = { type: 'line-graph', config: { bindings: [{ id: 'arm', name: '/Arm/Angle' }] } };
const pane = createPane();
const layout = setPaneWidget(pane, pane.id, graph);

test('hiding entries and changing a video keep a locked dashboard the same', () => {
	expect(changesLockedParts({ layout }, { layout: toggleBindingHidden(layout, pane.id, 'arm') })).toBe(false);

	const video = setPaneWidget(pane, pane.id, { type: 'video', config: {} });
	const picked = setWidgetOption(setWidgetOption(video, pane.id, 'video', 'qual12.mp4'), pane.id, 'sync', '83=296.5');
	expect(changesLockedParts({ layout: video }, { layout: picked })).toBe(false);
});

test('other edits change a locked dashboard', () => {
	expect(changesLockedParts({ layout }, { layout, name: 'Arm' })).toBe(true);
	expect(changesLockedParts({ layout }, { layout: splitPane(layout, pane.id, 'row') })).toBe(true);
	// Only the video widget's options can change, the same option on another widget can't
	expect(changesLockedParts({ layout }, { layout: setWidgetOption(layout, pane.id, 'video', 'qual12.mp4') })).toBe(
		true,
	);
	const recolored = { ...graph, config: { bindings: [{ id: 'arm', name: '/Arm/Angle', color: 2 }] } };
	expect(changesLockedParts({ layout }, { layout: setPaneWidget(pane, pane.id, recolored) })).toBe(true);
});
