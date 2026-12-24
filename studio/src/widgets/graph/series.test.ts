import { expect, test } from 'vite-plus/test';
import { resolveWidgetBindings, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { DataSet } from '@/data/data-set';
import { seriesSnapshot } from './series';

test('a live graph keeps its plot for new samples and updates its conversion when units change', () => {
	const data = new DataSet(() => {});
	const entry = data.addEntry('/Heading', 'double');
	data.setMetadata(entry, { unit: 'rad' });
	const widget = { type: 'graph', config: { bindings: [{ id: 'angle', name: entry.name }] } };
	const bindings = resolveWidgetBindings(widgetDefinitions.graph, widget, widgetBindings(widget), () => entry);
	const snapshot = seriesSnapshot(bindings, {}, undefined);
	const before = snapshot();
	expect(before.series[0]!.convert(Math.PI)).toBeCloseTo(180);
	data.addSample(entry, 1, Math.PI);
	expect(snapshot()).toBe(before);
	data.setMetadata(entry, { unit: 'deg' });
	expect(snapshot().series[0]!.convert(90)).toBeCloseTo(90);
});
