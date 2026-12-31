import { useSelector } from '@tanstack/react-store';
import { HStack } from '@astryxdesign/core/Layout';
import { Button } from '@astryxdesign/core/Button';
import { List, ListItem } from '@astryxdesign/core/List';
import { Heading } from '@astryxdesign/core/Text';
import { type HotkeyChord, normalizeHotkey, useHotkeyRecorder, useHotkeys } from '@tanstack/react-hotkeys';
import { Shortcut } from '@/components/shortcut';
import { toastManager } from '@/components/toast';
import { runInteractive } from '@/commands/registry';
import type { CommandItem } from './commands';
import { useExtensions } from './manager';

import { preferences, meta, chord, hasShortcuts, usePaletteCommands } from './use-palette-commands';
function ActiveShortcuts() {
	const { items } = usePaletteCommands();
	useHotkeys(
		items.flatMap((item) =>
			item.shortcut ? [{ hotkey: item.shortcut, callback: () => runInteractive(item, { type: 'shortcut' }) }] : [],
		),
		{ meta, requireReset: true, ignoreInputs: true, ignoreDefaultPrevented: true, conflictBehavior: 'allow' },
	);
	return null;
}

/** Finding conflicts follows every hotkey in Studio, so it only starts once an extension command could have a shortcut */
export function ExtensionShortcuts() {
	const extensions = useExtensions();
	const active = useSelector(preferences, (saved) => hasShortcuts(extensions, saved));
	return active ? <ActiveShortcuts /> : null;
}

function Binding({ item, reserved }: { item: CommandItem; reserved: ReadonlySet<string> }) {
	function save(key: HotkeyChord | null) {
		preferences.set((previous) => ({ ...previous, [item.id]: key }));
	}
	const recorder = useHotkeyRecorder({
		onRecord(key) {
			const normalized = normalizeHotkey(key);
			if (
				reserved.has(normalized) ||
				Object.entries(preferences.get()).some(([id, value]) => id !== item.id && chord(value) === normalized)
			) {
				toastManager.add({ type: 'error', title: 'That shortcut is already in use.' });
				return;
			}
			save(normalized);
		},
		onClear: () => save(null),
	});
	return (
		<HStack gap={2} align="center">
			{item.shortcut && <Shortcut hotkey={item.shortcut} />}{' '}
			<Button
				size="sm"
				label={recorder.isRecording ? 'Press keys…' : item.shortcut ? 'Change' : 'Assign'}
				onClick={recorder.startRecording}
			/>
		</HStack>
	);
}

export function ExtensionShortcutList() {
	const { items, reserved } = usePaletteCommands();
	if (items.length === 0) {
		return null;
	}
	return (
		<List density="compact" edge="flush" header={<Heading level={3}>Extensions</Heading>}>
			{items.map((item) => (
				<ListItem
					key={item.id}
					label={item.command.name}
					description={item.extension.manifest.name}
					endContent={<Binding item={item} reserved={reserved} />}
				/>
			))}
		</List>
	);
}
