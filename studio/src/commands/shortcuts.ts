import {
	detectPlatform,
	getKeyStateTracker,
	type Hotkey,
	type HotkeyChord,
	matchesHeldModifiers,
} from '@tanstack/react-hotkeys';
import { useSelector } from '@tanstack/react-store';
import { useDebounceValue } from 'usehooks-ts';
import menuCommands from './menu-commands.json';

/** Apps get the ⌘ versions of shortcuts that browsers reserve */
const desktop = STUDIO_NATIVE;
/** The macOS menu handles the primary shortcuts for its commands */
export const nativeMenu = STUDIO_DESKTOP && detectPlatform() === 'mac';

function menuShortcut(command: { shortcut: string }): HotkeyChord {
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- JSON imports widen the shortcut literals to string
	return command.shortcut as HotkeyChord;
}

/** Browsers reserve the ⌘ versions of these, so the web app only has the Alt versions */
export const shortcuts = {
	newWindow: menuShortcut(menuCommands.newWindow),
	newDashboard: desktop ? menuShortcut(menuCommands.newDashboard) : 'Alt+T',
	close: desktop ? menuShortcut(menuCommands.close) : 'Alt+W',
	closeDashboard: desktop ? menuShortcut(menuCommands.closeDashboard) : 'Alt+Shift+W',
	reopenDashboard: desktop ? menuShortcut(menuCommands.reopenDashboard) : 'Alt+Shift+T',
	copyDashboardLink: menuShortcut(menuCommands.copyDashboardLink),
	copyDashboardImage: 'Mod+C',
	exportVideo: menuShortcut(menuCommands.exportVideo),
	settings: desktop ? menuShortcut(menuCommands.settings) : 'Alt+,',
	logs: desktop ? menuShortcut(menuCommands.logs) : 'Alt+L',
	back: desktop ? menuShortcut(menuCommands.back) : 'Alt+[',
	forward: desktop ? menuShortcut(menuCommands.forward) : 'Alt+]',
	connect: menuShortcut(menuCommands.connect),
	// Like WPILib's editor extension, where F5 runs a project's first launch configuration, which simulates it
	startSimulator: menuShortcut(menuCommands.startSimulator),
	splitRight: menuShortcut(menuCommands.splitRight),
	splitDown: menuShortcut(menuCommands.splitDown),
	splitLeft: 'Mod+Shift+ArrowLeft',
	splitUp: 'Mod+Shift+ArrowUp',
	splitBestFit: menuShortcut(menuCommands.splitBestFit),
	zoom: menuShortcut(menuCommands.zoom),
	zoomInPage: menuShortcut(menuCommands.zoomInPage),
	zoomOutPage: menuShortcut(menuCommands.zoomOutPage),
	resetPageZoom: menuShortcut(menuCommands.resetPageZoom),
	editEntries: menuShortcut(menuCommands.editEntries),
	openLog: menuShortcut(menuCommands.openLog),
	openLogUrl: menuShortcut(menuCommands.openLogUrl),
	exportLive: menuShortcut(menuCommands.exportLive),
	save: 'Mod+S',
	undo: menuShortcut(menuCommands.undo),
	redo: menuShortcut(menuCommands.redo),
	toggleSidebar: menuShortcut(menuCommands.toggleSidebar),
	toggleEntryBrowser: menuShortcut(menuCommands.toggleEntryBrowser),
	keyboardShortcuts: menuShortcut(menuCommands.keyboardShortcuts),
	commandPalette: menuShortcut(menuCommands.commandPalette),
	findInConsole: menuShortcut(menuCommands.findInConsole),
	// Like a browser's new tab group, Ctrl+Alt elsewhere since Windows and Linux have no separate ⌘
	newFolderWithDashboards: detectPlatform() === 'mac' ? 'Control+Meta+N' : 'Control+Alt+N',
	searchEntries: '/',
	searchRuns: 'Mod+F',
	showRuns: 'R',
	showFiles: 'F',
	// Some browsers reserve the Mod version for Read Aloud.
	update: desktop ? menuShortcut(menuCommands.update) : 'Alt+Shift+U',
} as const satisfies Record<string, Hotkey>;

/** Windows and Linux also redo with Ctrl+Y */
export const redoAlternate: Hotkey | undefined = detectPlatform() === 'mac' ? undefined : 'Mod+Y';

export const dashboardNumbers = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

/** The shortcut that switches to the dashboard at `index` in the sidebar, if it has one */
export function dashboardShortcut(index: number): Hotkey | undefined {
	const number = dashboardNumbers[index];
	if (number === undefined) {
		return undefined;
	}
	return desktop ? `Mod+${number}` : `Alt+${number}`;
}

/** Whether the user is holding `shortcut`'s modifiers, so the sidebar can show it */
export function useShortcutHint(shortcut: Hotkey | undefined): boolean {
	// Unlike `useHotkeyHint`, this includes shortcuts that the native menu handles
	// oxlint-disable-next-line studio/no-getter-in-render -- The tracker is a singleton that never changes
	const held = useSelector(getKeyStateTracker().store, (state) => matchesHeldModifiers(shortcut, state.heldKeys));
	const [delayed] = useDebounceValue(held, 300);
	return held && delayed;
}
