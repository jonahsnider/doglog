import * as z from 'zod';
import { booleanOptions, choiceOptions, numberOption } from '@doglog/dashboards/widgets/widget-info';
import type { WidgetOption } from '@/widgets/widget-type';
import { optionColor, type ExtensionWidget } from './manifest';

function extensionOption(id: string, option: NonNullable<ExtensionWidget['options']>[string]): WidgetOption {
	const label = option.name;
	const base = { id, label, description: label };
	switch (option.type) {
		case 'boolean':
			return { id, label, ...booleanOptions('false', 'true'), default: String(option.default ?? false) };
		case 'select':
			return {
				id,
				label,
				...choiceOptions(option.choices.map((value) => ({ id: value, label: value }))),
				dropdown: true,
				default: option.default ?? option.choices[0]!,
			};
		case 'number': {
			let schema = z.number();
			if (option.min !== undefined) {
				schema = schema.min(option.min);
			}
			if (option.max !== undefined) {
				schema = schema.max(option.max);
			}
			const initial = Math.min(option.max ?? Infinity, Math.max(option.min ?? -Infinity, 0));
			return { ...base, schema: numberOption(schema), default: String(option.default ?? initial) };
		}
		case 'color':
			return {
				...base,
				schema: optionColor,
				format: 'color',
				default: option.default ?? '#000000',
			};
		default:
			return { ...base, schema: z.string(), default: option.default ?? '' };
	}
}

const options = new WeakMap<ExtensionWidget, Record<string, WidgetOption>>();
export function extensionOptions(widget: ExtensionWidget) {
	let definitions = options.get(widget);
	if (!definitions) {
		definitions = Object.fromEntries(
			Object.entries(widget.options ?? {}).map(([id, option]) => [id, extensionOption(id, option)]),
		);
		options.set(widget, definitions);
	}
	return definitions;
}
