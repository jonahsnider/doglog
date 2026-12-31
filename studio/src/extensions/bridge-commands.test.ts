import { createFieldOverlays } from './field-overlays';
import { createAnnotations } from '@/timeline/annotations';
import { expect, test } from 'vite-plus/test';
import { createPane } from '@doglog/dashboards/panes/layout';
import { handleCommand } from './bridge-commands';
import { configuration, subscriptions } from './bridge-data';
import type { ExtensionWidget } from './manifest';
import { getCursorTime, resetTimeline } from '@/timeline/timeline';
import { getViewRange, resetView } from '@/widgets/graph/view';
import { setActiveData } from '@/data/data-store';
import { DataSet } from '@/data/data-set';

const overlays = createFieldOverlays('test', () => {});
const annotations = createAnnotations({ id: 'test', name: 'Analysis' });
const widget: ExtensionWidget = {
	id: 'gauge',
	name: 'Gauge',
	entry: 'index.html',
	options: {
		max: { type: 'number', name: 'Max', min: 1, max: 10, default: 5 },
		labeled: { type: 'boolean', name: 'Labeled', default: true },
		shape: { type: 'select', name: 'Shape', choices: ['circle', 'line'] },
	},
};
const writes: [string, string | undefined][] = [];
const props = {
	bindings: [],
	options: { labeled: 'false', extensionState: 'null' },
	layout: createPane(),
	paneId: 'gauge',
	setOption(id: string, value: string | undefined) {
		writes.push([id, value]);
	},
};

test('commands use seconds on the same clock as sample columns', () => {
	const data = subscriptions();
	const log = new DataSet(() => {});
	const entry = log.addEntry('/speed', 'double');
	log.addSample(entry, 5_000_000, 0);
	log.addSample(entry, 10_000_000, 1);
	setActiveData(log);
	try {
		handleCommand({ type: 'seek', time: 1.25 }, props, widget, data, annotations, overlays);
		handleCommand({ type: 'seek', time: Number.NaN }, props, widget, data, annotations, overlays);
		expect(getCursorTime()).toBe(6_250_000);
		handleCommand({ type: 'view', range: { start: 1, end: 2 } }, props, widget, data, annotations, overlays);
		expect(getViewRange()).toEqual({ start: 6_000_000, end: 7_000_000 });
	} finally {
		setActiveData(undefined);
		resetTimeline(undefined);
		resetView();
	}
});

test('typed options and JSON state only accept writes to valid fields', () => {
	expect(configuration(props, widget, [])).toEqual({
		state: 'null',
		bindings: {},
		options: { max: 5, labeled: false, shape: 'circle' },
	});
	const data = subscriptions();
	for (const message of [
		{ type: 'option', id: 'max', value: 11 },
		{ type: 'option', id: 'max', value: '7' },
		{ type: 'option', id: 'shape', value: 'other' },
		{ type: 'option', id: 'extensionState', value: 'false' },
		{ type: 'option', id: 'toString', value: 'ignored' },
		{ type: 'state', json: 'bad json' },
		{ type: 'option', id: 'max', value: 7 },
		{ type: 'state', json: '[1,null,true]' },
	]) {
		handleCommand(message, props, widget, data, annotations, overlays);
	}
	expect(writes).toEqual([
		['max', '7'],
		['extensionState', '[1,null,true]'],
	]);
});
