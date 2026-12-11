import type { MenuEntry } from '@/components/app-context-menu';
import { type Anchor, type NativeMenuItem, showNativeMenu } from '@/ios/native-ui';

/**
 * Shows `entries` in an iOS menu from `anchor`, then runs the chosen one. Separators become the menu's sections, and
 * colors and choices become submenus with the picked one checked.
 */
export async function showMenuNatively(entries: readonly MenuEntry[], anchor: Anchor): Promise<void> {
	const handlers = new Map<string, () => void>();
	const choice = (id: string, title: string, checked: boolean, onSelect: () => void): NativeMenuItem => {
		handlers.set(id, onSelect);
		return { id, title, checked };
	};
	const convert = (list: readonly MenuEntry[], path: string): NativeMenuItem[] => {
		const sections: NativeMenuItem[][] = [[]];
		for (const [index, entry] of list.entries()) {
			const id = `${path}${index}`;
			const section = sections.at(-1)!;
			if (entry === 'separator') {
				sections.push([]);
			} else if (('items' in entry || 'choices' in entry) && entry.disabled === true) {
				// Submenus can't be disabled, so it's shown as an item that can't be chosen
				section.push({ title: entry.label, disabled: true });
			} else if ('items' in entry) {
				section.push({ title: entry.label, children: convert(entry.items, `${id}.`) });
			} else if ('choices' in entry) {
				section.push({
					title: entry.label,
					children: entry.choices.map(({ value, label }) =>
						choice(`${id}.${value}`, label, value === entry.value, () => entry.onValueChange(value)),
					),
				});
			} else if ('colors' in entry) {
				const colors = [
					{ label: 'No color', index: undefined },
					...entry.colors.map(({ label }, i) => ({ label, index: i })),
				];
				section.push({
					title: entry.label,
					children: colors.map(({ label, index: color }) =>
						choice(`${id}.${color ?? 'none'}`, label, color === entry.picked, () => entry.onPick(color)),
					),
				});
			} else if ('checked' in entry) {
				section.push(choice(id, entry.label, entry.checked, () => entry.onCheckedChange(!entry.checked)));
			} else {
				handlers.set(id, entry.onSelect);
				section.push({
					id,
					title: entry.label,
					subtitle: entry.description,
					destructive: entry.destructive,
					disabled: entry.disabled,
				});
			}
		}
		const filled = sections.filter((section) => section.length > 0);
		return filled.length > 1 ? filled.map((children) => ({ title: '', inline: true, children })) : (filled[0] ?? []);
	};

	const chosen = await showNativeMenu(anchor, convert(entries, ''));
	if (chosen !== null) {
		handlers.get(chosen)?.();
	}
}
