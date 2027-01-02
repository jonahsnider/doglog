// Adds the parts of widget options that use the device or are drawn to their definitions, see `WidgetOption`
import { extendOptions, type WidgetDefinition } from '@doglog/dashboards/widgets/widget-definition';
import type { WidgetOption } from '@/widgets/widget-type';

type DeviceParts = Partial<
	Pick<WidgetOption, 'infer' | 'initial' | 'fromAgent' | 'dropdown' | 'moreChoices' | 'menu' | 'control'>
>;

/** A widget definition's options, with what Studio adds to each by option ID */
export function withDeviceOptions(
	definition: Pick<WidgetDefinition, 'options'>,
	parts: Readonly<Record<string, DeviceParts>> = {},
): readonly WidgetOption[] {
	return extendOptions(definition.options ?? [], parts);
}
