import { AppActionMenu, type MenuEntry } from '@/components/app-context-menu';
import { SidebarMenuAction } from '@/sidebar/sidebar-ui';

type DashboardOptionsProps = {
	items: readonly MenuEntry[];
	hidden: boolean;
	label?: string;
};

/** A dashboard's or folder's context menu, opened from its `…` button */
export function DashboardOptions({ items, hidden, label = 'Dashboard options' }: DashboardOptionsProps) {
	return (
		<SidebarMenuAction hidden={hidden}>
			<AppActionMenu items={() => items} label={label} />
		</SidebarMenuAction>
	);
}
