import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { VStack } from '@astryxdesign/core/Layout';
import { Field } from '@astryxdesign/core/Field';
import { useId } from 'react';
import { useSelector } from '@tanstack/react-store';
import { fieldOverlays } from '@/extensions/field-overlays';
import { selection } from './overlays';
import type { OptionControlProps } from '../widget-type';

export function OverlayOptions({
	values,
	setOption,
	disabled,
}: Pick<OptionControlProps, 'values' | 'setOption' | 'disabled'>) {
	const id = useId();
	const groups = useSelector(fieldOverlays);
	const selected = selection(values['overlays']);
	const keys = new Set([...groups.map((group) => group.key), ...selected]);
	if (keys.size === 0) {
		return null;
	}
	return (
		<Field label="Field overlays" inputID={id} labelID={`${id}-label`} isGroupLabel>
			<VStack gap={2}>
				{[...keys].map((key) => (
					<CheckboxInput
						key={key}
						label={key.slice(key.indexOf(':') + 1)}
						description={key.split(':')[0]}
						isReadOnly={disabled}
						value={selected.has(key)}
						onChange={(show) => {
							const next = selection(values['overlays']);
							if (show) {
								next.add(key);
							} else {
								next.delete(key);
							}
							setOption('overlays', next.size > 0 ? JSON.stringify([...next]) : undefined);
						}}
					/>
				))}
			</VStack>
		</Field>
	);
}
