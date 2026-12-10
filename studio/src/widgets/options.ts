// A widget's options. Picked values are saved in its config's `options`, beside its bindings.
import * as z from 'zod';
import { findPane, type PaneNode, setPaneWidget, type Widget } from '@/panes/layout';
import type { EntryInfo } from '@/data/entry-kind';
import type {
	OptionValues,
	WidgetBinding,
	WidgetDefinition,
	WidgetOptionDefinition,
} from '@/widgets/widget-definition';
import type { WidgetOptionInfo } from '@/widgets/widget-info';

const configSchema = z
	.object({ options: z.record(z.string(), z.unknown()).catch({}) })
	.catch({ options: {} })
	.transform((config) => config.options);

function choiceSchema(option: WidgetOptionInfo) {
	if (option.kind === 'text') {
		return z.string().regex(option.pattern);
	}
	return option.openChoices
		? z.string().min(1)
		: z.string().refine((id) => option.choices.some((choice) => choice.id === id));
}

/** The choice picked for an option, `undefined` when none is, or the saved one isn't valid anymore */
export function pickedOption(widget: Widget | undefined, option: WidgetOptionInfo): string | undefined {
	return choiceSchema(option).safeParse(configSchema.parse(widget?.config)[option.id]).data;
}

/** The choice an option's Auto choice uses, `undefined` for options without one. `earlier` has the values of the options before it. */
export function inferredOption<E extends EntryInfo>(
	option: WidgetOptionDefinition<E>,
	bindings: readonly WidgetBinding<E>[],
	earlier: OptionValues,
	mobile: boolean,
): string | undefined {
	if (option.infer === undefined) {
		return undefined;
	}
	const inferred = option.infer(bindings, earlier, mobile);
	return inferred !== undefined && choiceSchema(option).safeParse(inferred).success ? inferred : option.default;
}

/** Every option's value as the widget uses it: the picked choice, or the inferred one, or the default */
export function optionValues<E extends EntryInfo>(
	type: Pick<WidgetDefinition<E>, 'options'>,
	widget: Widget | undefined,
	bindings: readonly WidgetBinding<E>[],
	mobile = false,
): OptionValues {
	const values: Record<string, string> = {};
	for (const option of type.options ?? []) {
		values[option.id] =
			pickedOption(widget, option) ?? inferredOption(option, bindings, values, mobile) ?? option.default;
	}
	return values;
}

/** The options a newly added widget starts with in `layout`, see `WidgetOptionDefinition.initial` */
export function initialOptions<E extends EntryInfo>(
	type: Pick<WidgetDefinition<E>, 'options'>,
	layout: PaneNode,
): Record<string, string> {
	return Object.fromEntries(
		(type.options ?? []).flatMap((option) => {
			const value = option.initial?.(layout);
			return value === undefined ? [] : [[option.id, value]];
		}),
	);
}

/** `widget` with the options it would start with when added to `layout`, keeping the ones it already picked */
export function withInitialOptions<E extends EntryInfo>(
	type: Pick<WidgetDefinition<E>, 'options'>,
	widget: Widget,
	layout: PaneNode,
): Widget {
	const options = { ...initialOptions(type, layout), ...configSchema.parse(widget.config) };
	if (Object.keys(options).length === 0) {
		return widget;
	}
	const config = z.record(z.string(), z.unknown()).catch({}).parse(widget.config);
	return { ...widget, config: { ...config, options } };
}

/** Pick an option's value in a pane's widget, `undefined` goes back to Auto or the default */
export function setWidgetOption(layout: PaneNode, paneId: string, id: string, value: string | undefined): PaneNode {
	const widget = findPane(layout, paneId)?.widget;
	if (widget === undefined) {
		return layout;
	}

	const { options: _, ...rest } = z.record(z.string(), z.unknown()).catch({}).parse(widget.config);
	const { [id]: __, ...others } = configSchema.parse(widget.config);
	const options = value === undefined ? others : { ...others, [id]: value };
	return setPaneWidget(layout, paneId, {
		...widget,
		config: Object.keys(options).length > 0 ? { ...rest, options } : rest,
	});
}
