import { TextInput } from '@astryxdesign/core/TextInput';
import { type ComponentType, type SVGProps, useRef, useState } from 'react';
import { isEnterKey } from '@/lib/keyboard';

/**
 * Takes the place of a dashboard's or folder's row while it's renamed. Calls `onSave` with the new name when it loses
 * focus, unless the name didn't change or the user pressed Escape.
 */
export function RenameInput({
	label,
	initialName,
	placeholder,
	icon,
	onSave,
	onDone,
}: {
	label: string;
	initialName: string;
	placeholder?: string | undefined;
	icon: ComponentType<SVGProps<SVGSVGElement>>;
	onSave: (name: string) => void;
	onDone: () => void;
}) {
	const [name, setName] = useState(initialName);
	const cancelled = useRef(false);
	return (
		<TextInput
			label={label}
			isLabelHidden
			value={name}
			onChange={setName}
			placeholder={placeholder}
			startIcon={icon}
			hasAutoFocus
			onFocus={(event) => {
				if (event.target instanceof HTMLInputElement) {
					event.target.select();
				}
			}}
			onBlur={() => {
				if (!cancelled.current && name !== initialName) {
					onSave(name);
				}
				onDone();
			}}
			onKeyDown={(event) => {
				if (isEnterKey(event)) {
					event.currentTarget.blur();
				} else if (event.key === 'Escape') {
					cancelled.current = true;
					event.currentTarget.blur();
				}
			}}
		/>
	);
}
