import * as z from 'zod';
import { Code } from '@astryxdesign/core/Code';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Field } from '@astryxdesign/core/Field';
import { HStack } from '@astryxdesign/core/Layout';
import { useId } from 'react';
import type { WidgetOption } from '@/widgets/widget-type';

export function ValueControl({
	option,
	value,
	disabled,
	onChange,
}: {
	option: Extract<WidgetOption, { description: string }>;
	value: string;
	disabled: boolean;
	onChange: (value: string) => void;
}) {
	const input = useId();
	const { label, schema } = option;
	if (schema instanceof z.ZodCodec) {
		const number = schema.out;
		return (
			<NumberInput
				label={label}
				size="sm"
				width="100%"
				isReadOnly={disabled}
				min={number.minValue ?? undefined}
				max={number.maxValue ?? undefined}
				isIntegerOnly={number.format === 'safeint'}
				value={Number(value)}
				onChange={(next) => onChange(String(next))}
			/>
		);
	}
	if (option.format === 'color') {
		return (
			<Field label={label} inputID={input}>
				<HStack gap={3} vAlign="center">
					<input
						id={input}
						type="color"
						disabled={disabled}
						value={value}
						onChange={(event) => onChange(event.currentTarget.value)}
					/>
					<Code color="secondary">{value}</Code>
				</HStack>
			</Field>
		);
	}
	return <TextInput label={label} size="sm" width="100%" isReadOnly={disabled} value={value} onChange={onChange} />;
}
