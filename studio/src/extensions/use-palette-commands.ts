import { useSelector } from '@tanstack/react-store';
import { type HotkeyChord, normalizeHotkey, validateHotkey, useHotkeyRegistrations } from '@tanstack/react-hotkeys';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';
import { supportsExtensions } from '@/embed/mode';
import { type Extension, useExtensions } from './manager';
import { type CommandItem, extensionCommands } from './commands';
export const preferences = createPersistedAtom(
	'extensionShortcuts',
	z.record(z.string(), z.string().nullable()),
	{},
	{ saveInitial: false },
);
export const meta = { name: 'Extension command' };

export function chord(key: string | null | undefined) {
	if (key === null || key === undefined || key.length === 0) {
		return undefined;
	}
	const check = validateHotkey(key);
	return check.valid && check.warnings.length === 0 ? normalizeHotkey(key) : undefined;
}

export function assignShortcuts(
	items: CommandItem[],
	saved: Readonly<Record<string, string | null>>,
	reserved: ReadonlySet<string>,
) {
	const used = new Set(reserved);
	const assigned = new Map<string, HotkeyChord>();
	for (const item of items.toSorted(
		(a, b) => Number(Object.hasOwn(saved, b.id)) - Number(Object.hasOwn(saved, a.id)),
	)) {
		const key = chord(Object.hasOwn(saved, item.id) ? saved[item.id] : item.command.shortcut);
		if (key && !used.has(key)) {
			assigned.set(item.id, key);
			used.add(key);
		}
	}
	return items.map((item) => ({ ...item, shortcut: assigned.get(item.id) }));
}

function paletteCommands(extensions: readonly Extension[]) {
	return supportsExtensions ? extensionCommands(extensions, 'palette') : [];
}

/** Whether any extension command suggests a shortcut or has one the user picked, even if another command has taken it */
export function hasShortcuts(extensions: readonly Extension[], saved: Readonly<Record<string, string | null>>) {
	return paletteCommands(extensions).some(
		(item) => chord(Object.hasOwn(saved, item.id) ? saved[item.id] : item.command.shortcut) !== undefined,
	);
}

export function usePaletteCommands() {
	const extensions = useExtensions();
	const saved = useSelector(preferences);
	const registrations = useHotkeyRegistrations();
	const reserved = new Set(
		registrations.flatMap((registration) =>
			registration.kind === 'chord' && registration.options.meta?.name !== meta.name
				? [normalizeHotkey(registration.hotkey)]
				: [],
		),
	);
	const items = assignShortcuts(paletteCommands(extensions), saved, reserved);
	return { items, reserved };
}
