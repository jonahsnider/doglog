import * as z from 'zod';
import { choiceOptions, widgetOptions } from './widget-info.ts';
import { expect, test } from 'vite-plus/test';
import { createPane, findPane } from '../panes/layout.ts';
import { resolveBindings } from './bindings.ts';
import { widgetDefinitions } from './definitions.ts';
import { optionValues, setWidgetOption } from './options.ts';
import type { WidgetDefinition, WidgetOptionDefinition } from './widget-definition.ts';

const layout: WidgetOptionDefinition = {
	id: 'layout',
	label: 'Layout',
	...choiceOptions([
		{ id: 'xbox', label: 'Xbox' },
		{ id: 'ps4', label: 'PS4' },
	]),
	default: 'xbox',
	infer: (bindings) => bindings[0]?.name,
};

const type: WidgetDefinition = {
	id: 'test',
	name: 'Test',
	accepts: [],
	options: [layout],
};

const bound = (name: string) => resolveBindings(type, [{ id: 'a', name }], () => undefined);
const widget = (options?: unknown) => ({ type: 'test', config: { bindings: [], options } });

test('an option without a picked choice uses the inferred one', () => {
	expect(optionValues(type, widget(), bound('ps4'))).toEqual({ layout: 'ps4' });
});

test('inferred choices that are not one of the choices fall back to the default', () => {
	expect(optionValues(type, widget(), bound('switch'))).toEqual({ layout: 'xbox' });
});

test('a picked choice wins over the inferred one, unless it is not valid anymore', () => {
	expect(optionValues(type, widget({ layout: 'xbox' }), bound('ps4'))).toEqual({ layout: 'xbox' });
	expect(optionValues(type, widget({ layout: 'n64' }), bound('ps4'))).toEqual({ layout: 'ps4' });
	expect(optionValues(type, widget('invalid'), bound('ps4'))).toEqual({ layout: 'ps4' });
});

test('setting an option keeps the bindings, and unsetting it goes back to Auto', () => {
	const pane = { ...createPane(), widget: { type: 'test', config: { bindings: [{ id: 'a', name: 'ps4' }] } } };
	const picked = setWidgetOption(pane, pane.id, 'layout', 'xbox');
	expect(findPane(picked, pane.id)?.widget?.config).toEqual({
		bindings: [{ id: 'a', name: 'ps4' }],
		options: { layout: 'xbox' },
	});

	const unset = setWidgetOption(picked, pane.id, 'layout', undefined);
	expect(findPane(unset, pane.id)?.widget?.config).toEqual({ bindings: [{ id: 'a', name: 'ps4' }] });
});

test.each([
	['blue-wall', 'blue-top', 'blue-left'],
	['center', 'red-top', 'red-left'],
])('field in %s coordinates adapts only its Auto orientation', (coordinates, portrait, landscape) => {
	const field = { type: 'field', config: { options: { coordinates } } };
	expect(optionValues(widgetDefinitions.field, field, [], true)['orientation']).toBe(portrait);
	expect(optionValues(widgetDefinitions.field, field, [], false)['orientation']).toBe(landscape);
	const picked = { ...field, config: { options: { coordinates, orientation: 'red-left' } } };
	expect(optionValues(widgetDefinitions.field, picked, [], true)['orientation']).toBe('red-left');
});

test('typed controls expose their bounds and round-trip saved dashboard values', () => {
	const { fov } = widgetOptions.field;
	expect(z.toJSONSchema(fov.schema)).toMatchObject({ type: 'integer', minimum: 30, maximum: 90 });
	expect(fov.schema.encode(70)).toBe('70');
	expect(fov.schema.safeEncode(91).success).toBe(false);
	expect(optionValues(widgetDefinitions.field, widget({ fov: '29' }), [])['fov']).toBe('45');
	const { serpentine } = widgetOptions.leds;
	expect(serpentine.schema.decode('off')).toBe(false);
	expect(serpentine.schema.encode(true)).toBe('on');
});
