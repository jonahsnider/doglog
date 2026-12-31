import { expect, test } from 'vite-plus/test';
import { createWidget, resolveBindings, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { optionValues, setWidgetOption } from '@doglog/dashboards/widgets/options';
import { createPane, findPane } from '@doglog/dashboards/panes/layout';
import { acceptsEntry } from '@doglog/dashboards/widgets/widget-definition';
import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { createSamples } from '@/data/samples';
import { extensionWidgets, pageWidgetType } from './registration';
import type { ExtensionManifest } from './manifest';

const manifest: ExtensionManifest = {
	id: 'org.team581.test',
	name: 'Test',
	version: '1.0.0',
	studioVersion: '2026.7.0',
	widgets: [
		{
			id: 'meter',
			name: 'Meter',
			entry: 'meter.html',
			bindings: {
				target: { name: 'Target', type: 'double' },
				actual: { name: 'Actual', type: 'double', default: '/Measured' },
				others: { name: 'Other readings', type: 'double', multiple: true },
			},
			options: {
				label: { name: 'Label', type: 'string', default: 'Speed' },
				limit: { name: 'Limit', type: 'number', min: 10 },
				tint: { name: 'Tint', type: 'color', default: '#abc123' },
				visible: { name: 'Visible', type: 'boolean', default: true },
				mode: { name: 'Mode', type: 'select', choices: ['Speed', 'Position'] },
			},
		},
	],
};
const extension = {
	key: 'development:org.team581.test',
	source: 'development',
	active: true,
	manifest,
	baseUrl: 'https://localhost/',
} as const;

function entry(name: string, type = 'double') {
	const kind = getEntryKind(type);
	return { name, type, kind, metadata: {}, samples: createSamples(kind) };
}

test('default paths pick the named role and repeated values fill a multiple binding', () => {
	const type = extensionWidgets([extension])[0]!;
	expect(type.id).toBe('org.team581.test/meter');
	expect(acceptsEntry(type, entry('/Count', 'int64'))).toBe(false);
	const defaults = widgetBindings(createWidget(type));
	expect(defaults.map(({ name }) => name)).toEqual(['/Measured']);
	const more = widgetBindings(createWidget(type, ['/Target', '/First', '/Second']));
	expect(resolveBindings(type, [...defaults, ...more], (name) => entry(name)).map(({ role }) => role?.id)).toEqual([
		'actual',
		'target',
		'others',
		'others',
	]);
});

test('disabling and restoring an extension keeps the saved options and private state', () => {
	const type = extensionWidgets([extension])[0]!;
	const pane = { ...createPane(), widget: createWidget(type) };
	const state = '{"units":"rpm"}';
	const saved = setWidgetOption(setWidgetOption(pane, pane.id, 'extensionState', state), pane.id, 'visible', 'false');
	expect(extensionWidgets([{ ...extension, active: false }])).toEqual([]);
	const restored = extensionWidgets([extension])[0]!;
	expect(restored.component).toBe(type.component);
	const widget = findPane(saved, pane.id)?.widget;
	expect(widget?.config).toMatchObject({ options: { extensionState: state } });
	expect(optionValues(restored, widget, [])).toEqual({
		label: 'Speed',
		limit: '10',
		tint: '#abc123',
		visible: 'false',
		mode: 'Speed',
	});
});

test('a saved number outside the current manifest bounds uses the default without overwriting it', () => {
	const type = extensionWidgets([extension])[0]!;
	const widget = { type: type.id, config: { options: { limit: '9', tint: '#ABCDEF' } } };
	expect(optionValues(type, widget, [])).toMatchObject({ limit: '10', tint: '#ABCDEF' });
	expect(widget.config.options.limit).toBe('9');
	expect(optionValues(type, { ...widget, config: { options: { limit: '12.5' } } }, [])['limit']).toBe('12.5');
});

test('page-only widgets are left out of dashboards but still open as a page', () => {
	const [meter] = manifest.widgets;
	const report = { id: 'report', name: 'Report', entry: 'report.html', pageOnly: true };
	const withPage = { ...extension, manifest: { ...manifest, widgets: [meter!, report] } };
	expect(extensionWidgets([withPage]).map(({ id }) => id)).toEqual(['org.team581.test/meter']);
	expect(pageWidgetType(withPage, report).id).toBe('org.team581.test/report');
});
