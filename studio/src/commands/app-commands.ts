// oxlint-disable max-lines -- Every app-wide command is kept together, it's mostly their labels and shortcuts
import { connectRemotely, relayChoices } from '@/relay/destinations';
import { relaySupported } from '@/relay/state';
import { embedded } from '@/embed/mode';
import { type Hotkey, type UseHotkeyDefinition, useHotkeys } from '@tanstack/react-hotkeys';
import { type RegisteredRouter, useRouter } from '@tanstack/react-router';
import AppWindowIcon from 'lucide-react/icons/app-window';
import ArrowLeftIcon from 'lucide-react/icons/arrow-left';
import ArrowRightIcon from 'lucide-react/icons/arrow-right';
import BoxIcon from 'lucide-react/icons/box';
import CloudIcon from 'lucide-react/icons/cloud';
import Columns2Icon from 'lucide-react/icons/columns-2';
import Columns3Icon from 'lucide-react/icons/columns-3';
import DownloadIcon from 'lucide-react/icons/download';
import FolderOpenIcon from 'lucide-react/icons/folder-open';
import FolderPlusIcon from 'lucide-react/icons/folder-plus';
import FolderSyncIcon from 'lucide-react/icons/folder-sync';
import GlobeIcon from 'lucide-react/icons/globe';
import HistoryIcon from 'lucide-react/icons/history';
import ImageIcon from 'lucide-react/icons/image';
import KeyboardIcon from 'lucide-react/icons/keyboard';
import LayoutGridPlusIcon from 'lucide-react/icons/layout-grid-plus';
import LinkIcon from 'lucide-react/icons/link';
import ListTodoIcon from 'lucide-react/icons/list-todo';
import LockIcon from 'lucide-react/icons/lock';
import LockOpenIcon from 'lucide-react/icons/lock-open';
import Maximize2Icon from 'lucide-react/icons/maximize-2';
import PanelLeftIcon from 'lucide-react/icons/panel-left';
import PanelRightOpenIcon from 'lucide-react/icons/panel-right-open';
import PlayIcon from 'lucide-react/icons/play';
import PlusIcon from 'lucide-react/icons/plus';
import PowerIcon from 'lucide-react/icons/power';
import PowerOffIcon from 'lucide-react/icons/power-off';
import RadioTowerIcon from 'lucide-react/icons/radio-tower';
import Redo2Icon from 'lucide-react/icons/redo-2';
import RefreshCwIcon from 'lucide-react/icons/refresh-cw';
import Rows2Icon from 'lucide-react/icons/rows-2';
import SearchIcon from 'lucide-react/icons/search';
import SettingsIcon from 'lucide-react/icons/settings';
import SigmaIcon from 'lucide-react/icons/sigma';
import SquareXIcon from 'lucide-react/icons/square-x';
import TextSearchIcon from 'lucide-react/icons/text-search';
import Undo2Icon from 'lucide-react/icons/undo-2';
import VideoIcon from 'lucide-react/icons/video';
import XIcon from 'lucide-react/icons/x';
import ZoomInIcon from 'lucide-react/icons/zoom-in';
import ZoomOutIcon from 'lucide-react/icons/zoom-out';
import type { LucideIcon } from 'lucide-react/types';
import { openCommandPaletteAt, toggleCommandPalette } from '@/commands/command-palette-handle';
import { editorHistory } from './editor-history';
import { newComputed } from '@/computed/editing';
import {
	canUndoOrRedo,
	closeCurrentDashboard,
	closeFocused,
	dashboardNumbers,
	nativeMenu,
	newDashboard,
	newWindow,
	openDashboardAt,
	openLogs,
	openLogUrlPrompt,
	openSettings,
	redoAlternate,
	reopenDashboard,
	shortcuts,
	startConnect,
	undoOrRedo,
} from '@/commands/commands';
import {
	balancePanes,
	canBalancePanes,
	canCopyCurrentDashboardImage,
	canCopyCurrentDashboardLink,
	canEditEntries,
	canExportCurrentDashboardVideo,
	canFindInConsole,
	canSplitFocused,
	canSplitFocusedBestFit,
	canToggleEntryBrowser,
	canZoomFocused,
	copyCurrentDashboardImage,
	copyCurrentDashboardLink,
	currentDashboard,
	exportCurrentDashboardVideo,
	paneCommandDashboard,
	findInConsole,
	splitFocused,
	splitFocusedBestFit,
	toggleDashboardEntryBrowser,
	toggleEntryEditing,
	toggleFocusedZoom,
} from '@/commands/dashboard-commands';
import { canGoInHistory, goInHistory } from '@/commands/history';
import type { RegisteredCommand } from '@/commands/registry';
import { toggleKeyboardShortcutsDialog } from '@/commands/keyboard-shortcuts-dialog-handle';
import menuCommands from '@/commands/menu-commands.json';
import { closedStore, lockDashboards } from '@/dashboards/dashboards';
import { showLockedToast } from '@/dashboards/lock-ui';
import { canExportLive, exportLive, exportLiveShortcut } from '@/data/export-live';
import { chooseLog } from '@/data/open-log';
import { canCapture } from '@/desktop/capture';
import { zoomPage } from '@/desktop/page-zoom';
import { isExportingVideo } from '@/desktop/video-export';
import { focusEntrySearch } from '@/entries/editing';
import { canEditDashboards } from '@/embed/options';
import { requestSidebarToggle } from '@/sidebar/sidebar';
import { newFolderWithSelected, selectedOrOpenIds } from '@/sidebar/selection';
import { setEnabled, simulatorStore } from '@/simulator/connection';
import { canStartOrRestartSimulator, runStartSimulator } from '@/simulator/start-simulator';
import { checkOrInstallUpdate } from '@/updater';
import { mobileLayoutQuery } from '@/lib/mobile-layout';
import { getLastRobot, getRobotProjects } from '@/three/robot-projects';

const desktop = STUDIO_DESKTOP;

/** An app-wide command, which its shortcut, the macOS menu bar, the keyboard shortcuts list, and the command palette run */
export interface AppCommand {
	/** In sentence case, the macOS menu bar converts it to title case */
	label: string;
	/** Shown next to it in the command palette */
	icon: LucideIcon;
	/** Opens one of the sidebar's pages, which the command palette lists as a page */
	page?: true;
	/** Other words the command palette finds it by */
	keywords?: readonly string[];
	shortcut?: Hotkey;
	/** Hotkeys that also run it, even where the macOS menu bar handles `shortcut` */
	alternates?: readonly Hotkey[];
	/** Whether this platform has it at all */
	available?: boolean;
	/** Its shortcut is handled where it's used instead of app-wide, and the menu bar doesn't show it */
	ownHotkey?: true;
	/** Left out of the macOS menu bar, whose shortcuts would take its keys from text fields, so its shortcut is handled here there too */
	notInMenuBar?: true;
	/** Leaves its shortcut to the browser and other handlers while it can't run */
	passThrough?: true;
	/** Text fields handle its shortcut themselves */
	ignoreInputs?: true;
	/** Changes the dashboard pane commands act on, so a locked dashboard shows a toast instead, see `runCommand()` */
	editsDashboard?: true;
	/** Whether it can run right now, the menu bar disables it and the command palette hides it otherwise */
	canRun?: (router: RegisteredRouter) => boolean;
	run: (router: RegisteredRouter) => void;
}

/** The web app only has the Alt versions of shortcuts browsers reserve, which the desktop app also keeps */
function reservedAlternate(hotkey: Hotkey): Hotkey[] {
	return STUDIO_NATIVE ? [hotkey] : [];
}

/** Every command with a shortcut, except ones with `ownHotkey` or `notInMenuBar`, must be in the macOS menu bar, which handles it there */
export const commands = {
	newWindow: {
		label: menuCommands.newWindow.label,
		icon: AppWindowIcon,
		shortcut: shortcuts.newWindow,
		available: desktop,
		run: newWindow,
	},
	newDashboard: {
		label: menuCommands.newDashboard.label,
		icon: PlusIcon,
		shortcut: shortcuts.newDashboard,
		alternates: reservedAlternate('Alt+T'),
		run: (router) => newDashboard(router),
	},
	newComputedEntry: {
		label: 'New computed entry',
		icon: SigmaIcon,
		keywords: ['formula', 'calculated', 'derived'],
		canRun: (router) => paneCommandDashboard(router) !== undefined,
		run: () => newComputed(),
	},
	close: {
		label: menuCommands.close.label,
		icon: XIcon,
		keywords: desktop ? ['dashboard', 'window'] : ['dashboard'],
		shortcut: shortcuts.close,
		alternates: reservedAlternate('Alt+W'),
		canRun: (router) => !isExportingVideo() && (desktop || currentDashboard(router) !== undefined),
		run: closeFocused,
	},
	closeDashboard: {
		label: menuCommands.closeDashboard.label,
		icon: SquareXIcon,
		shortcut: shortcuts.closeDashboard,
		alternates: reservedAlternate('Alt+Shift+W'),
		canRun: (router) => currentDashboard(router) !== undefined,
		run: closeCurrentDashboard,
	},
	reopenDashboard: {
		label: menuCommands.reopenDashboard.label,
		icon: HistoryIcon,
		shortcut: shortcuts.reopenDashboard,
		alternates: reservedAlternate('Alt+Shift+T'),
		canRun: () => closedStore.get().length > 0,
		run: reopenDashboard,
	},
	newFolderWithDashboards: {
		label: 'New folder with dashboard',
		icon: FolderPlusIcon,
		keywords: ['group'],
		shortcut: shortcuts.newFolderWithDashboards,
		// Acts on the dashboards selected in the sidebar, which the macOS menu bar doesn't know about
		notInMenuBar: true,
		// Types characters with AltGr on some keyboard layouts
		ignoreInputs: true,
		canRun: (router) => canEditDashboards() && selectedOrOpenIds(router).length > 0,
		run: newFolderWithSelected,
	},
	undo: {
		editsDashboard: true,
		label: menuCommands.undo.label,
		icon: Undo2Icon,
		shortcut: shortcuts.undo,
		ignoreInputs: true,
		canRun: (router) => canUndoOrRedo(router, 'undo'),
		run: (router) => undoOrRedo(router, 'undo'),
	},
	redo: {
		editsDashboard: true,
		label: menuCommands.redo.label,
		icon: Redo2Icon,
		shortcut: shortcuts.redo,
		alternates: redoAlternate === undefined ? [] : [redoAlternate],
		ignoreInputs: true,
		canRun: (router) => canUndoOrRedo(router, 'redo'),
		run: (router) => undoOrRedo(router, 'redo'),
	},
	update: {
		// Like its shortcut, it downloads the update once one is found, then restarts into it
		label: menuCommands.update.label,
		icon: RefreshCwIcon,
		keywords: ['install', 'version'],
		shortcut: shortcuts.update,
		run: () => void checkOrInstallUpdate(),
	},
	commandPalette: {
		label: menuCommands.commandPalette.label,
		icon: SearchIcon,
		shortcut: shortcuts.commandPalette,
		run: toggleCommandPalette,
	},
	keyboardShortcuts: {
		label: menuCommands.keyboardShortcuts.label,
		icon: KeyboardIcon,
		keywords: ['hotkeys', 'keybindings'],
		shortcut: shortcuts.keyboardShortcuts,
		run: toggleKeyboardShortcutsDialog,
	},
	back: {
		label: menuCommands.back.label,
		icon: ArrowLeftIcon,
		shortcut: shortcuts.back,
		alternates: reservedAlternate('Alt+['),
		canRun: () => canGoInHistory(-1),
		run: (router) => goInHistory(router, -1),
	},
	forward: {
		label: menuCommands.forward.label,
		icon: ArrowRightIcon,
		shortcut: shortcuts.forward,
		alternates: reservedAlternate('Alt+]'),
		canRun: () => canGoInHistory(1),
		run: (router) => goInHistory(router, 1),
	},
	logs: {
		label: menuCommands.logs.label,
		icon: FolderSyncIcon,
		page: true,
		shortcut: shortcuts.logs,
		alternates: reservedAlternate('Alt+L'),
		run: openLogs,
	},
	deviceNames: {
		label: 'Edit device names',
		icon: ListTodoIcon,
		keywords: ['CAN', 'Phoenix', 'HOOT', 'doglog.jsonc'],
		canRun: () => desktop || !matchMedia(mobileLayoutQuery).matches,
		run: (router) => {
			const projects = getRobotProjects();
			const robot =
				router.state.location.pathname === '/robot-editor'
					? router.state.location.search.robot
					: projects.length === 1
						? projects[0]?.name
						: undefined;
			void router.navigate({ to: '/robot-editor', search: (previous) => ({ ...previous, robot, devices: true }) });
		},
	},
	robotEditor: {
		label: 'Edit robot',
		icon: BoxIcon,
		keywords: ['Robot editor', 'CAD', 'model', 'parts', 'doglog.jsonc'],
		// Not offered in the phone layout, see "Editor on phones" in the Robot editor's spec
		canRun: () => desktop || !matchMedia(mobileLayoutQuery).matches,
		run: (router) => {
			const projects = getRobotProjects();
			const last = getLastRobot();
			const robot = projects.find(({ name }) => name === last)?.name ?? projects[0]?.name;
			void router.navigate({ to: '/robot-editor', search: { robot } });
		},
	},
	cloud: {
		label: 'Cloud',
		icon: CloudIcon,
		page: true,
		run: (router) => void router.navigate({ to: '/cloud' }),
	},
	settings: {
		label: menuCommands.settings.label,
		icon: SettingsIcon,
		page: true,
		keywords: ['preferences'],
		shortcut: shortcuts.settings,
		alternates: reservedAlternate('Alt+,'),
		run: openSettings,
	},
	toggleSidebar: {
		label: menuCommands.toggleSidebar.label,
		icon: PanelLeftIcon,
		shortcut: shortcuts.toggleSidebar,
		run: requestSidebarToggle,
	},
	toggleEntryBrowser: {
		label: menuCommands.toggleEntryBrowser.label,
		icon: PanelRightOpenIcon,
		shortcut: shortcuts.toggleEntryBrowser,
		passThrough: true,
		canRun: canToggleEntryBrowser,
		run: toggleDashboardEntryBrowser,
	},
	searchEntries: {
		label: 'Search entries',
		icon: TextSearchIcon,
		shortcut: shortcuts.searchEntries,
		// The entry browser handles it
		ownHotkey: true,
		canRun: canToggleEntryBrowser,
		run: focusEntrySearch,
	},
	findInConsole: {
		label: menuCommands.findInConsole.label,
		icon: TextSearchIcon,
		keywords: ['search', 'filter', 'messages'],
		shortcut: shortcuts.findInConsole,
		passThrough: true,
		canRun: canFindInConsole,
		run: findInConsole,
	},
	splitRight: {
		editsDashboard: true,
		label: menuCommands.splitRight.label,
		icon: Columns2Icon,
		shortcut: shortcuts.splitRight,
		canRun: (router) => canSplitFocused(router, 'row'),
		run: (router) => splitFocused(router, 'row'),
	},
	splitDown: {
		editsDashboard: true,
		label: menuCommands.splitDown.label,
		icon: Rows2Icon,
		shortcut: shortcuts.splitDown,
		canRun: (router) => canSplitFocused(router, 'column'),
		run: (router) => splitFocused(router, 'column'),
	},
	splitLeft: {
		editsDashboard: true,
		label: 'Split left',
		icon: Columns2Icon,
		shortcut: shortcuts.splitLeft,
		// Selects text to the start of the line
		ignoreInputs: true,
		notInMenuBar: true,
		canRun: (router) => canSplitFocused(router, 'row'),
		run: (router) => splitFocused(router, 'row', true),
	},
	splitUp: {
		editsDashboard: true,
		label: 'Split up',
		icon: Rows2Icon,
		shortcut: shortcuts.splitUp,
		// Selects text to the start of the field
		ignoreInputs: true,
		notInMenuBar: true,
		canRun: (router) => canSplitFocused(router, 'column'),
		run: (router) => splitFocused(router, 'column', true),
	},
	splitBestFit: {
		editsDashboard: true,
		label: menuCommands.splitBestFit.label,
		icon: LayoutGridPlusIcon,
		keywords: ['auto', 'automatic'],
		shortcut: shortcuts.splitBestFit,
		canRun: canSplitFocusedBestFit,
		run: splitFocusedBestFit,
	},
	balanceSplits: {
		editsDashboard: true,
		label: menuCommands.balanceSplits.label,
		icon: Columns3Icon,
		keywords: ['equalize', 'evenly', 'reset', 'resize', 'sizes'],
		canRun: canBalancePanes,
		run: balancePanes,
	},
	lockDashboard: {
		label: 'Lock dashboard',
		icon: LockIcon,
		keywords: ['freeze', 'read-only'],
		canRun: (router) => {
			const dashboard = currentDashboard(router);
			return dashboard !== undefined && dashboard.locked !== true;
		},
		run: (router) => lockCurrentDashboard(router, true),
	},
	unlockDashboard: {
		label: 'Unlock dashboard',
		icon: LockOpenIcon,
		keywords: ['edit'],
		canRun: (router) => currentDashboard(router)?.locked === true,
		run: (router) => lockCurrentDashboard(router, false),
	},
	zoom: {
		label: menuCommands.zoom.label,
		icon: Maximize2Icon,
		keywords: ['maximize'],
		shortcut: shortcuts.zoom,
		canRun: canZoomFocused,
		run: toggleFocusedZoom,
	},
	zoomInPage: {
		label: menuCommands.zoomInPage.label,
		icon: ZoomInIcon,
		shortcut: shortcuts.zoomInPage,
		// A shifted = can reach the webview as either = or +.
		alternates: ['Mod+Shift+[Equal]', 'Mod++'],
		available: desktop,
		run: () => zoomPage(1),
	},
	zoomOutPage: {
		label: menuCommands.zoomOutPage.label,
		icon: ZoomOutIcon,
		shortcut: shortcuts.zoomOutPage,
		available: desktop,
		run: () => zoomPage(-1),
	},
	resetPageZoom: {
		label: menuCommands.resetPageZoom.label,
		icon: Maximize2Icon,
		keywords: ['reset', 'zoom', '100%'],
		shortcut: shortcuts.resetPageZoom,
		available: desktop,
		run: () => zoomPage(0),
	},
	editEntries: {
		editsDashboard: true,
		label: menuCommands.editEntries.label,
		icon: ListTodoIcon,
		shortcut: shortcuts.editEntries,
		canRun: canEditEntries,
		run: toggleEntryEditing,
	},
	openLog: {
		label: menuCommands.openLog.label,
		icon: FolderOpenIcon,
		keywords: ['wpilog', 'file'],
		shortcut: shortcuts.openLog,
		run: chooseLog,
	},
	openLogUrl: {
		label: menuCommands.openLogUrl.label,
		icon: GlobeIcon,
		keywords: ['log', 'link'],
		shortcut: shortcuts.openLogUrl,
		run: openLogUrlPrompt,
	},
	exportLive: {
		label: menuCommands.exportLive.label,
		icon: DownloadIcon,
		keywords: ['save', 'export', 'wpilog'],
		shortcut: exportLiveShortcut,
		canRun: canExportLive,
		run: () => void exportLive(),
	},
	exportLiveUncompressed: {
		label: menuCommands.exportLiveUncompressed.label,
		icon: DownloadIcon,
		keywords: ['save', 'export', 'wpilog'],
		canRun: canExportLive,
		run: () => void exportLive(false),
	},
	connectRemotely: {
		label: connectRemotely,
		icon: GlobeIcon,
		keywords: ['relay', 'robot', 'live'],
		available: relaySupported,
		run: (router) => openCommandPaletteAt({ label: connectRemotely, items: () => relayChoices(router) }),
	},
	connect: {
		label: menuCommands.connect.label,
		icon: RadioTowerIcon,
		keywords: ['robot', 'simulator', 'live', 'networktables'],
		shortcut: shortcuts.connect,
		run: startConnect,
	},
	copyDashboardLink: {
		label: menuCommands.copyDashboardLink.label,
		icon: LinkIcon,
		keywords: ['share', 'url'],
		shortcut: shortcuts.copyDashboardLink,
		passThrough: true,
		canRun: canCopyCurrentDashboardLink,
		run: (router) => {
			copyCurrentDashboardLink(router);
		},
	},
	copyDashboardImage: {
		label: menuCommands.copyDashboardImage.label,
		icon: ImageIcon,
		keywords: ['screenshot', 'capture'],
		shortcut: shortcuts.copyDashboardImage,
		available: canCapture,
		// ⌘C stays with Copy, which falls back to copying the dashboard's image
		ownHotkey: true,
		canRun: canCopyCurrentDashboardImage,
		run: copyCurrentDashboardImage,
	},
	startSimulator: {
		label: menuCommands.startSimulator.label,
		icon: PlayIcon,
		keywords: ['simulation', 'robot code', 'gradle'],
		shortcut: shortcuts.startSimulator,
		available: desktop,
		canRun: canStartOrRestartSimulator,
		run: runStartSimulator,
	},
	enableRobot: {
		label: 'Enable robot',
		icon: PowerIcon,
		keywords: ['simulator', 'driver station'],
		canRun: () => simulatorStore.get().status === 'connected',
		run: () => setEnabled(true),
	},
	disableRobot: {
		label: 'Disable robot',
		icon: PowerOffIcon,
		keywords: ['simulator', 'driver station'],
		canRun: () => simulatorStore.get().status === 'connected',
		run: () => setEnabled(false),
	},
	exportVideo: {
		label: menuCommands.exportVideo.label,
		icon: VideoIcon,
		keywords: ['record', 'capture'],
		shortcut: shortcuts.exportVideo,
		available: canCapture,
		canRun: canExportCurrentDashboardVideo,
		run: exportCurrentDashboardVideo,
	},
} satisfies Record<string, AppCommand>;

function lockCurrentDashboard(router: RegisteredRouter, locked: boolean): void {
	const dashboard = currentDashboard(router);
	if (dashboard) {
		lockDashboards([dashboard.id], locked);
	}
}

export function canRunCommand(router: RegisteredRouter, command: AppCommand): boolean {
	return command.available !== false && (command.canRun?.(router) ?? true);
}

/** The locked dashboard a command would edit, if it would edit one */
function lockedDashboardFor(router: RegisteredRouter, command: AppCommand): string | undefined {
	if (editorHistory.current && (command === commands.undo || command === commands.redo)) {
		return undefined;
	}
	const dashboard = command.editsDashboard ? paneCommandDashboard(router) : undefined;
	return dashboard?.locked === true ? dashboard.id : undefined;
}

/** Whether a command would edit a locked dashboard, which the command palette leaves out */
function blockedByLock(router: RegisteredRouter, command: AppCommand): boolean {
	return lockedDashboardFor(router, command) !== undefined;
}

/** Run a command, or say the dashboard is locked instead of editing it */
export function runCommand(router: RegisteredRouter, command: AppCommand): void {
	const locked = lockedDashboardFor(router, command);
	if (locked === undefined) {
		command.run(router);
	} else {
		showLockedToast(locked);
	}
}

/** The commands that can run right now, as the command palette lists them */
export function appCommands(router: RegisteredRouter): RegisteredCommand[] {
	return Object.entries<AppCommand>(commands).flatMap(([id, command]) =>
		canRunCommand(router, command) && !blockedByLock(router, command)
			? [
					{
						id,
						name: command.label,
						icon: command.icon,
						page: command.page,
						keywords: command.keywords,
						shortcut: command.shortcut,
						// Some act on the robot, which extensions can't do
						public: false,
						run: () => {
							runCommand(router, command);
							return undefined;
						},
					},
				]
			: [],
	);
}

function commandHotkeys(router: RegisteredRouter, command: AppCommand): UseHotkeyDefinition[] {
	if (command.available === false || command.ownHotkey || command.shortcut === undefined) {
		return [];
	}
	const callback = (event: KeyboardEvent) => {
		// Checked first, since commands that edit the dashboard can't run while it's locked
		if (blockedByLock(router, command) || canRunCommand(router, command)) {
			event.preventDefault();
			runCommand(router, command);
		} else if (!command.passThrough) {
			event.preventDefault();
		}
	};
	const options = {
		preventDefault: false,
		stopPropagation: !command.passThrough,
		...(command.ignoreInputs ? { ignoreInputs: true } : {}),
	};
	return [
		// The macOS menu bar handles it there
		{
			hotkey: command.shortcut,
			callback,
			options: { ...options, enabled: !nativeMenu || command.notInMenuBar === true },
		},
		...(command.alternates ?? []).map((hotkey) => ({ hotkey, callback, options })),
	];
}

export function useGlobalShortcuts(): void {
	const router = useRouter();

	useHotkeys(
		[
			...Object.values<AppCommand>(commands).flatMap((command) => commandHotkeys(router, command)),
			...dashboardNumbers.flatMap((number) => [
				{ hotkey: `Alt+${number}` as const, callback: () => openDashboardAt(router, number - 1) },
				{
					hotkey: `Mod+${number}` as const,
					callback: () => openDashboardAt(router, number - 1),
					options: { enabled: STUDIO_NATIVE },
				},
			]),
		],
		// Embeds have no app commands, see the embedding spec
		{ requireReset: true, enabled: !embedded },
	);
}
