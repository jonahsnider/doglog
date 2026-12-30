import type { NativeChoice, NativeControl } from '@/panes/native-option-types';

/** Picks a camera by name, which might not be available now */
export function cameraControl(
	{ id, label, value }: { id: string; label: string; value: string },
	names: readonly string[],
	set: (name: string) => void,
): NativeControl {
	const choices: NativeChoice[] = names.map((name) => ({ id: name, label: name }));
	if (!names.includes(value)) {
		choices.unshift({
			id: value,
			label: value ? `${value} (unavailable)` : names.length > 0 ? 'Choose camera' : 'No cameras available',
		});
	}
	return {
		id,
		label,
		kind: 'choice',
		value,
		choices,
		readOnly: names.length === 0,
		set(name) {
			// Only advertised cameras can be picked, not the ones above
			if (typeof name === 'string' && names.includes(name)) {
				set(name);
			}
			return undefined;
		},
	};
}
