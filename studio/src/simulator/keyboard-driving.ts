import { getHotkeyManager, useHotkey } from '@tanstack/react-hotkeys';
import { useSelector } from '@tanstack/react-store';
import { useEffect } from 'react';
import { toggleCommandPalette } from '@/commands/command-palette-handle';
import { nativeMenu, shortcuts } from '@/commands/shortcuts';
import { setEnabled } from '@/simulator/connection';
import { keyboardDriving, pressKey, releaseKey, releaseKeys, setKeyboardDriving } from '@/simulator/controllers';
import { reservedKeys } from '@/simulator/inputs';
import { simulatorSettingsStore } from '@/simulator/settings';

function editing(target: EventTarget | null): boolean {
	return (
		target instanceof Element &&
		target.closest(
			'input, textarea, select, [contenteditable], [role="combobox"], [role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], dialog, [data-binding-key]',
		) !== null
	);
}

/** Listen above dashboard widgets even when the sidebar shrinks to its rail. */
export function useKeyboardDriving(enabled: boolean): void {
	const driving = useSelector(keyboardDriving);
	useHotkey(shortcuts.commandPalette, toggleCommandPalette, {
		scope: 'simulator',
		enabled: enabled && driving && !nativeMenu,
		requireReset: true,
	});
	const controllers = useSelector(simulatorSettingsStore, (settings) => settings.controllers);
	useEffect(() => {
		if (!enabled || !driving) {
			return undefined;
		}
		const keys = new Set(
			controllers.flatMap((controller) => (controller.type === 'keyboard' ? Object.values(controller.bindings) : [])),
		);
		if (keys.size === 0) {
			return undefined;
		}
		const release = getHotkeyManager().activateScope('simulator', { exclusive: true });
		const onFocus = (event: FocusEvent) => {
			if (editing(event.target)) {
				releaseKeys();
			}
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if (editing(event.target) || event.isComposing || event.metaKey || event.ctrlKey) {
				return;
			}
			if (event.code === 'Escape') {
				setKeyboardDriving(false);
			} else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
				if (!event.repeat) {
					setEnabled(false);
				}
			} else if (keys.has(event.code) && !reservedKeys.has(event.code)) {
				if (!event.repeat) {
					pressKey(event.code);
				}
			} else {
				return;
			}
			event.preventDefault();
			event.stopPropagation();
		};
		const onKeyUp = (event: KeyboardEvent) => {
			releaseKey(event.code);
			if (!editing(event.target) && keys.has(event.code)) {
				event.preventDefault();
				event.stopPropagation();
			}
		};
		window.addEventListener('focusin', onFocus);
		window.addEventListener('keydown', onKeyDown, true);
		window.addEventListener('keyup', onKeyUp, true);
		return () => {
			window.removeEventListener('focusin', onFocus);
			window.removeEventListener('keydown', onKeyDown, true);
			window.removeEventListener('keyup', onKeyUp, true);
			releaseKeys();
			release();
		};
	}, [enabled, driving, controllers]);
}
