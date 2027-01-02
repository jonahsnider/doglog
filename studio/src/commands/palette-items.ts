import { checkOrInstallUpdate } from '@/updater';
import { relayChoices } from '@/relay/destinations';
import type { Hotkey } from '@tanstack/react-hotkeys';
import FileIcon from 'lucide-react/icons/file';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import { type ComponentType, createElement, type SVGProps } from 'react';
import { appCommands, type commands } from '@/commands/app-commands';
import { type RegisteredCommand, runInteractive, variationItems } from '@/commands/registry';
import { dashboardShortcut } from '@/commands/commands';
import { type Dashboard, getVisibleDashboards } from '@/dashboards/dashboards';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import { openLogPath, openRecentLogHandle } from '@/data/open-log';
import { recentLogLabels, type useRecentLogHandles } from '@/data/recent-logs';
import type { RegisteredRouter } from '@tanstack/react-router';
import PaletteIcon from 'lucide-react/icons/palette';
import SunMoonIcon from 'lucide-react/icons/sun-moon';
import { PageIcon } from '@/extensions/page-icon';
import type { PageItem } from '@/extensions/pages';
import { settingsStore, updateSettings } from '@/settings';
import RotateCwIcon from 'lucide-react/icons/rotate-cw';
import { runningSimulatorStore, simulatorProjectItems, simulatorProjects } from '@/simulator/start-simulator';
import {
	defaultThemePreset,
	themeLabels,
	themePresetLabels,
	themePresets,
	themes,
} from '@doglog/dashboards/theme/choices';
import { colorsTeamNumberStore } from '@/theme/team-colors';

export interface PaletteItem {
	id: string;
	label: string;
	icon: ComponentType<SVGProps<SVGSVGElement>>;
	/** What kind of thing it is, shown on the right instead of grouping the results */
	kind: 'Dashboard' | 'Page' | 'Widget' | 'Command' | 'Log';
	/** Shown after the label, ex. an option's value */
	detail?: string | undefined;
	tooltip?: string | undefined;
	keywords?: readonly string[] | undefined;
	shortcut?: Hotkey | undefined;
	/** Chosen, it lists these instead of running, ex. an option's choices */
	items?: () => PaletteItem[];
	/** What its items change, shown above them, ex. the widget an option is for. Its items' items keep it. */
	target?: { icon: ComponentType<SVGProps<SVGSVGElement>>; label: string } | undefined;
	/** The current choice among its page's items */
	checked?: boolean;
	run?: () => void;
	/** The items it's listed under when searching shows it outside of them, ex. `Orientation` for one of its choices */
	parent?: string | undefined;
	/** Matched ranges of its parent and label, see `HighlightedText` and `searchText()` */
	ranges?: number[] | undefined;
}

/** Undo and redo act on the focused text field, which would be the palette's search box */
const notInPalette = new Set<string>(['commandPalette', 'undo', 'redo'] satisfies (keyof typeof commands)[]);

function registeredItem(command: RegisteredCommand): PaletteItem {
	const choices = command.variations;
	return {
		id: `${command.manifest ? 'extension' : 'command'}:${command.id}`,
		label: command.name,
		icon: command.icon,
		kind: command.page === true ? 'Page' : 'Command',
		detail: command.manifest?.name,
		tooltip: command.description,
		keywords: command.keywords,
		shortcut: command.shortcut,
		...(choices && typeof choices !== 'function'
			? { items: () => variationItems(command, { type: 'palette' }, choices) }
			: { run: () => runInteractive(command, { type: 'palette' }) }),
	};
}

/** The commands that can run right now, pages first and extensions' last */
export function commandItems(router: RegisteredRouter, extensionCommands: readonly RegisteredCommand[]): PaletteItem[] {
	const items = appCommands(router)
		.filter(({ id }) => !notInPalette.has(id))
		.toSorted((a, b) => Number(b.page === true) - Number(a.page === true))
		.map((command) => {
			const item = registeredItem(command);
			if (command.id === 'update') {
				item.run = () => void checkOrInstallUpdate('check');
			} else if (command.id === 'connectRemotely') {
				item.items = () => relayChoices(router);
			} else if (command.id === 'startSimulator') {
				const project = runningSimulatorStore.get();
				const running = project !== undefined;
				item.label = running ? 'Restart simulator' : 'Start simulator';
				if (running) {
					item.id = `simulator:restart:${project}`;
					item.icon = RotateCwIcon;
				} else if (simulatorProjects().length > 1) {
					item.items = simulatorProjectItems;
					return item;
				}
				const { run } = item;
				item.run = () => {
					if (runningSimulatorStore.get() === project) {
						run?.();
					}
				};
			}
			return item;
		});
	return [...items, ...extensionCommands.map((command) => registeredItem(command))];
}

export function themeItems(): PaletteItem[] {
	const { theme, themePreset } = settingsStore.get();
	const currentPreset = themePreset ?? defaultThemePreset;
	const teamNumber = colorsTeamNumberStore.get();
	return [
		{
			id: 'theme:mode',
			label: 'Theme',
			icon: SunMoonIcon,
			kind: 'Command',
			detail: themeLabels[theme],
			keywords: ['appearance', 'color scheme'],
			items: () =>
				themes.map((value) => ({
					id: `theme:mode:${value}`,
					label: themeLabels[value],
					icon: SunMoonIcon,
					kind: 'Command',
					checked: value === theme,
					run: () => updateSettings({ theme: value }),
				})),
		},
		{
			id: 'theme:preset',
			label: 'Theme color',
			icon: PaletteIcon,
			kind: 'Command',
			detail: themePresetLabels[currentPreset](teamNumber),
			keywords: ['appearance', 'color theme', 'preset'],
			items: () =>
				themePresets.map((value) => ({
					id: `theme:preset:${value}`,
					label: themePresetLabels[value](teamNumber),
					icon: PaletteIcon,
					kind: 'Command',
					checked: value === currentPreset,
					run: () => updateSettings({ themePreset: value }),
				})),
		},
	];
}

export function dashboardItems(router: RegisteredRouter, dashboards: readonly Dashboard[]): PaletteItem[] {
	// Dashboards in collapsed folders don't have a shortcut
	const visible = getVisibleDashboards();
	return dashboards.map((dashboard) => ({
		id: `dashboard:${dashboard.id}`,
		label: dashboardName(dashboard),
		icon: LayoutDashboardIcon,
		kind: 'Dashboard',
		keywords: ['dashboard'],
		shortcut: dashboardShortcut(visible.indexOf(dashboard)),
		run: () => void router.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: dashboard.id } }),
	}));
}

export function extensionPageItems(router: RegisteredRouter, pages: readonly PageItem[]): PaletteItem[] {
	return pages.map((item) => ({
		id: `extension-page:${item.id}`,
		label: item.page.name,
		icon: (props) => createElement(PageIcon, { ...props, item }),
		kind: 'Page',
		detail: item.extension.manifest.name,
		run: () => void router.navigate({ to: item.href }),
	}));
}

export function recentLogItems(
	savedPaths: readonly string[],
	handles: ReturnType<typeof useRecentLogHandles>,
): PaletteItem[] {
	// Only the desktop app can open paths, ignore any saved on the web
	const paths = STUDIO_DESKTOP ? savedPaths : [];
	const labels = recentLogLabels(paths);
	return [
		...paths.map((path, index): PaletteItem => ({
			id: `recent:${path}`,
			label: labels[index]!,
			icon: FileIcon,
			kind: 'Log',
			keywords: [path],
			run: () => void openLogPath(path),
		})),
		...(handles ?? []).map((recent): PaletteItem => ({
			id: `recent:${recent.id}`,
			label: recent.handle.name,
			icon: FileIcon,
			kind: 'Log',
			run: () => void openRecentLogHandle(recent.handle),
		})),
	];
}
