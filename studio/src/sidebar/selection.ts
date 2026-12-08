import { useHotkey } from '@tanstack/react-hotkeys';
import { useRouter } from '@tanstack/react-router';
import { type MouseEvent, useState } from 'react';
import { currentDashboard } from '@/commands/dashboard-commands';
import type { MenuAction } from '@/components/app-context-menu';
import { type Dashboard, duplicateDashboards, lockDashboards } from '@/dashboards/dashboards';
import { closeDashboards } from '@/dashboards/close-dashboards';
import { splitDashboards } from '@/dashboards/panes';
import { canJoinLayouts } from '@/panes/layout';

/**
 * ⌘ or Ctrl-clicking dashboards selects them along with the open one, and Shift-clicking selects every dashboard
 * from the last one clicked. Their menus then act on every selected dashboard.
 */
export function useDashboardSelection(dashboards: Dashboard[]) {
	const router = useRouter();
	const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(new Set());
	const [anchorId, setAnchorId] = useState<string>();
	const selected = dashboards.filter((dashboard) => selectedIds.has(dashboard.id));
	const ids = selected.map((dashboard) => dashboard.id);
	const clear = () => {
		// Keeps the empty set, otherwise opening a dashboard re-renders every dashboard in the sidebar
		setSelectedIds((current) => (current.size === 0 ? current : new Set()));
		setAnchorId(undefined);
	};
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
			setSelectedIds(new Set(from === -1 ? [dashboard.id] : all.slice(Math.min(from, to), Math.max(from, to) + 1)));
			return true;
		}

		if (event.metaKey || event.ctrlKey) {
			const toggled = new Set(selected.length > 0 || openId === undefined ? ids : [openId]);
			if (!toggled.delete(dashboard.id)) {
				toggled.add(dashboard.id);
			}
			setSelectedIds(toggled);
			setAnchorId(dashboard.id);
			return true;
		}

		clear();
		return false;
	};

	const allLocked = selected.length > 0 && selected.every((dashboard) => dashboard.locked === true);
	const menuItems: (MenuAction | 'separator')[] = [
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
			label: `Close ${ids.length} dashboards`,
			onSelect: () => {
				closeDashboards(ids);
				clear();
			},
		},
	];

	return {
		isSelected: (dashboard: Dashboard) => selected.length > 1 && selectedIds.has(dashboard.id),
		click,
		clear,
		menuItems,
		duplicate: (duplicated: readonly string[]) => void open(duplicateDashboards(duplicated)[0]),
	};
}

export type DashboardSelection = ReturnType<typeof useDashboardSelection>;
