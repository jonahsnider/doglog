import { TextInput, type TextInputProps } from '@astryxdesign/core/TextInput';
import { parseUnit } from '@doglog/dashboards/data/units';
import { useState } from 'react';
import { isEnterKey } from '@/lib/keyboard';
import { evaluateExpression, typedFraction } from '@/tuning/expression';

type Props = Pick<TextInputProps, 'label' | 'labelTooltip' | 'isLabelHidden' | 'placeholder'> & {
	unit?: string;
	formatValue?: (value: number) => string;
	step: number;
	min?: number;
	max?: number;
} & (
		| { hasClear: true; value: number | null; onChange: (value: number | null) => void }
		| { hasClear?: false; value: number; onChange: (value: number) => void }
	);

/** Keep the expression as a draft so each edit is one undo step. */
export function ExpressionInput({
	value,
	step,
	min,
	max,
	unit,
	formatValue = String,
	hasClear,
	onChange,
	...input
}: Props) {
	const [draft, setDraft] = useState<string>();
	const [fraction, setFraction] = useState<{ text: string; value: number }>();
	const [invalid, setInvalid] = useState(false);
	// A limit or the field's rounding can change the value the editor actually stores.
	const shown = fraction?.value === value ? fraction.text : value === null ? '' : formatValue(value);
	const reset = () => {
		setDraft(undefined);
		setInvalid(false);
	};
	const commit = (direction?: 1 | -1) => {
		if (draft === undefined && !direction) {
			return;
		}
		const empty = draft?.trim() === '';
		if (empty && !direction) {
			setFraction(undefined);
			if (hasClear === true && value !== null) {
				onChange(null);
			}
			reset();
			return;
		}
		let next =
			draft === undefined || empty
				? value
				: evaluateExpression(draft, unit === undefined ? undefined : parseUnit(unit));
		if (next === undefined) {
			setInvalid(true);
			return;
		}
		if (direction) {
			// Step to the next grid line even when the expression falls between steps.
			const base = min ?? 0;
			if (next === null) {
				next = direction === 1 ? base : (max ?? 0);
			} else {
				const position = (next - base) / step;
				const index = Math.floor(direction * position + 1e-9) + 1;
				next = Number((base + direction * index * step).toFixed(12));
			}
		}
		if (next === null || !Number.isFinite(next)) {
			setInvalid(true);
			return;
		}
		const bounded = Math.max(min ?? -Infinity, Math.min(max ?? Infinity, next));
		const text = draft === undefined || direction ? undefined : typedFraction(draft);
		setFraction(text === undefined ? undefined : { text, value: next });
		if (bounded !== value) {
			onChange(bounded);
		}
		reset();
	};
	return (
		<TextInput
			{...input}
			size="sm"
			width="100%"
			hasClear={hasClear}
			value={draft ?? shown}
			status={invalid ? { type: 'error', message: 'Invalid expression' } : undefined}
			onChange={(text) => {
				setDraft(text);
				setInvalid(false);
			}}
			onBlur={() => commit()}
			onKeyDown={(event) => {
				if (event.nativeEvent.isComposing) {
					return;
				}
				if (isEnterKey(event)) {
					commit();
				} else if (event.key === 'Escape') {
					reset();
				} else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
					event.preventDefault();
					commit(event.key === 'ArrowUp' ? 1 : -1);
				}
			}}
		/>
	);
}
