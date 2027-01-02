import { useHotkey } from '@tanstack/react-hotkeys';
import { type RegisteredRouter, useRouter } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import type { MouseEvent } from 'react';
import { currentDashboard } from '@/commands/dashboard-commands';
import { shortcuts } from '@/commands/shortcuts';
import type { MenuEntry } from '@/components/app-context-menu';
import { type Dashboard, duplicateDashboards, getVisibleDashboards, lockDashboards } from '@/dashboards/dashboards';
import { newFolderWithDashboards } from '@/sidebar/folder-actions';
import { closeDashboards } from '@/dashboards/close-dashboards';
import { splitDashboards } from '@/dashboards/panes';
import { canJoinLayouts } from '@doglog/dashboards/panes/layout';

/**
 * The dashboards selected in the sidebar, and the last one ⌘ or Ctrl-clicked, which Shift-clicking selects from. Kept
 * outside the sidebar so app commands can act on them.
 */
const selectionStore = createAtom<{ ids: ReadonlySet<string>; anchorId: string | undefined }>({
	ids: new Set<string>(),
	anchorId: undefined,
});

function clearSelection(): void {
	// Keeps the empty set, otherwise opening a dashboard re-renders every dashboard in the sidebar
	selectionStore.set((current) => (current.ids.size === 0 ? current : { ids: new Set<string>(), anchorId: undefined }));
}

/** The dashboards selected in the sidebar in sidebar order, or the open one when there isn't a selection */
export function selectedOrOpenIds(router: RegisteredRouter): string[] {
	const { ids } = selectionStore.get();
	const selected = getVisibleDashboards().flatMap((dashboard) => (ids.has(dashboard.id) ? [dashboard.id] : []));
	if (selected.length > 1) {
		return selected;
	}
	const open = currentDashboard(router);
	return open ? [open.id] : [];
}

/** Put the selected dashboards, or the open one, in a new folder, see `newFolderWithDashboards()` */
export function newFolderWithSelected(router: RegisteredRouter): void {
	newFolderWithDashboards(router, selectedOrOpenIds(router));
	clearSelection();
}

/**
 * ⌘ or Ctrl-clicking dashboards selects them along with the open one, and Shift-clicking selects every dashboard
 * from the last one clicked. Their menus then act on every selected dashboard. `dashboards` are the ones shown in the
 * sidebar, so ranges skip collapsed folders. `moveTo` is the selection's Move to submenu.
 */
export function useDashboardSelection(dashboards: Dashboard[], moveTo: (ids: readonly string[]) => MenuEntry) {
	const router = useRouter();
	const { ids: selectedIds, anchorId } = useSelector(selectionStore);
	const selected = dashboards.filter((dashboard) => selectedIds.has(dashboard.id));
	const ids = selected.map((dashboard) => dashboard.id);
	const clear = clearSelection;
	useHotkey('Escape', clear, { enabled: selected.length > 0 });

	const open = async (id: string | undefined) => {
		clear();
		if (id !== undefined) {
			await router.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: id } });
		}
	};

	/** Handles a click on a dashboard, returns whether it changed the selection instead of opening the dashboard */
	const click = (event: MouseEvent, dashboard: Dashboard): boolean => {
		// Read on click rather than subscribed to, so navigating doesn't re-render every dashboard in the sidebar
		const openId = currentDashboard(router)?.id;
		if (event.shiftKey) {
			const all = dashboards.map((other) => other.id);
			const from = all.indexOf(anchorId ?? openId ?? dashboard.id);
			const to = all.indexOf(dashboard.id);
			selectionStore.set({
				ids: new Set(from === -1 ? [dashboard.id] : all.slice(Math.min(from, to), Math.max(from, to) + 1)),
				anchorId,
			});
			return true;
		}

		if (event.metaKey || event.ctrlKey) {
			const toggled = new Set(selected.length > 0 || openId === undefined ? ids : [openId]);
			if (!toggled.delete(dashboard.id)) {
				toggled.add(dashboard.id);
			}
			selectionStore.set({ ids: toggled, anchorId: dashboard.id });
			return true;
		}

		clear();
		return false;
	};

	const allLocked = selected.length > 0 && selected.every((dashboard) => dashboard.locked === true);
	const menuItems: MenuEntry[] = [
		{
			label: 'Open as split',
			// Panes would be narrower than a quarter of the dashboard, or a locked dashboard would change
			disabled:
				!canJoinLayouts(selected.map((dashboard) => dashboard.layout)) ||
				selected.some((dashboard) => dashboard.locked === true),
			// Opened first, otherwise closing the open dashboard selects the one below it instead
			onSelect: () => void open(ids[0]).then(() => splitDashboards(ids)),
		},
		{ label: 'Duplicate dashboards', onSelect: () => void open(duplicateDashboards(ids)[0]) },
		{
			label: allLocked ? 'Unlock dashboards' : 'Lock dashboards',
			onSelect: () => lockDashboards(ids, !allLocked),
		},
		'separator',
		{
			label: 'New folder with dashboards',
			shortcut: shortcuts.newFolderWithDashboards,
			onSelect: () => {
				newFolderWithDashboards(router, ids);
				clear();
			},
		},
		moveTo(ids),
		'separator',
		{
			label: `Close ${ids.length} dashboards`,
			accessKey: 'Backspace',
			onSelect: () => {
				closeDashboards(ids);
				clear();
			},
		},
	];

	return {
		isSelected: (dashboard: Dashboard) => selected.length > 1 && selectedIds.has(dashboard.id),
		/** The selected dashboards in sidebar order */
		ids,
		click,
		clear,
		menuItems,
		duplicate: (duplicated: readonly string[]) => void open(duplicateDashboards(duplicated)[0]),
	};
}

export type DashboardSelection = ReturnType<typeof useDashboardSelection>;
