import { HStack, StackItem } from '@astryxdesign/core/Layout';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';
import type { OptionControlProps } from '@/widgets/widget-type';

export function FieldOfView({ values, setOption, disabled }: OptionControlProps) {
	const { id, label, schema, default: defaultFov } = widgetOptions.field.fov;
	const value = values[id] ?? defaultFov;
	if (disabled) {
		return (
			<Selector
				label={label}
				size="sm"
				width="100%"
				options={[{ value, label: `${value}°` }]}
				value={value}
				isReadOnly
			/>
		);
	}
	const input = {
		label,
		min: schema.out.minValue!,
		max: schema.out.maxValue!,
		value: Number(value),
		onChange: (degrees: number) => setOption(id, String(degrees)),
	};
	return (
		<HStack gap={2} vAlign="end">
			<StackItem size="fill">
				<Slider {...input} width="100%" valueDisplay="none" formatValue={(degrees) => `${degrees}°`} />
			</StackItem>
			<NumberInput {...input} size="sm" width={64} isLabelHidden isIntegerOnly units="°" statusVariant="tooltip" />
		</HStack>
	);
}
