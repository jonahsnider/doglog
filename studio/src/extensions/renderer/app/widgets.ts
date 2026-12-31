// The widgets extensions can show. Each loads its code when it's first shown.
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import type { WidgetOption, WidgetType } from '@/widgets/widget-type';
import type { WidgetType as WidgetId } from '../../../../../packages/extension-sdk/src/renderer';

type RendererWidget = Omit<WidgetType, 'icon' | 'component'> & Pick<WidgetType, 'component'>;

function widget(
	id: keyof typeof widgetDefinitions,
	component: WidgetType['component'],
	parts: { options?: readonly WidgetOption[]; rendersEmpty?: boolean } = {},
): RendererWidget {
	return { ...widgetDefinitions[id], ...parts, component };
}

const widgetLoaders = {
	value: async () => widget('value', (await import('@/widgets/value/value')).ValueWidget),
	graph: async () => widget('graph', (await import('@/widgets/graph/graph')).Graph),
	field: async () => {
		const [{ Field }, { fieldOptions }] = await Promise.all([
			import('@/widgets/field/field'),
			import('@/widgets/field/options'),
		]);
		return widget('field', Field, { options: fieldOptions, rendersEmpty: true });
	},
	robot: async () => widget('robot', (await import('@/widgets/robot/robot')).Robot, { rendersEmpty: true }),
	swerve: async () => widget('swerve', (await import('@/widgets/swerve/swerve')).Swerve),
	histogram: async () => widget('histogram', (await import('@/widgets/histogram/histogram')).Histogram),
	table: async () => widget('table', (await import('@/widgets/table/table')).TableWidget),
	console: async () => widget('console', (await import('@/widgets/console/console')).Console),
	controller: async () => {
		const [{ Controller }, { controllerOptions }] = await Promise.all([
			import('@/widgets/controller/controller'),
			import('@/widgets/controller/options'),
		]);
		return widget('controller', Controller, { options: controllerOptions, rendersEmpty: true });
	},
	leds: async () => widget('leds', (await import('@/widgets/leds/leds')).Leds),
} satisfies Record<WidgetId, () => Promise<RendererWidget>>;

const loaded = new Map<WidgetId, Promise<RendererWidget>>();
/** The same promise each time, so React can wait on it while rendering */
export function loadWidget(id: WidgetId): Promise<RendererWidget> {
	let promise = loaded.get(id);
	if (!promise) {
		promise = widgetLoaders[id]();
		// Tried again next time, ex. once the device is back online
		promise.catch(() => loaded.delete(id));
		loaded.set(id, promise);
	}
	return promise;
}
