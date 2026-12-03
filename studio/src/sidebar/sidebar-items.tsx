import InfoIcon from 'lucide-react/icons/info';
import { aboutDialogOpen } from '@/components/about-dialog-handle';
import { embedded } from '@/embed/mode';
import { useLocation } from '@tanstack/react-router';
import CloudIcon from 'lucide-react/icons/cloud';
import FolderSyncIcon from 'lucide-react/icons/folder-sync';
import SlidersHorizontalIcon from 'lucide-react/icons/sliders-horizontal';
import { shortcuts } from '@/commands/commands';
import { TooltipLabel } from '@/components/tooltip-label';
import { AppSidebarFooter } from '@/sidebar/app-sidebar-footer';
import { ShortcutHint } from '@/sidebar/shortcut-hint';
import { SidebarDashboards } from '@/sidebar/sidebar-dashboards';
import {
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from '@/sidebar/sidebar-ui';
import { SourceList } from '@/sidebar/source-list';

function noop(): void {}

export function SidebarItems({
	belowTitleBar = false,
	expanded = true,
	closing = false,
	onShow = noop,
}: {
	/** Leaves room for the title bar above the header, see `sidebar-ui.css` */
	belowTitleBar?: boolean;
	expanded?: boolean;
	closing?: boolean;
	onShow?: () => void;
}) {
	// Follows navigations as soon as they start, like the dashboards, so only the page being opened is selected
	const pathname = useLocation({ select: (location) => location.pathname });
	// An embed's sidebar only switches between the host page's dashboards, see the embedding spec
	if (embedded) {
		return (
			<>
				{/* Empty, it only keeps the dashboards below the title bar */}
				<SidebarHeader data-below-title-bar={belowTitleBar ? '' : undefined} />
				<SidebarContent>
					<SidebarDashboards />
				</SidebarContent>
				<SidebarFooter>
					<SidebarMenu>
						<SidebarMenuItem>
							<SidebarMenuButton size="sm" tooltip="About DogLog Studio" onClick={() => aboutDialogOpen.set(true)}>
								<InfoIcon />
								<span>About</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarFooter>
			</>
		);
	}
	return (
		<>
			<SidebarHeader data-below-title-bar={belowTitleBar ? '' : undefined}>
				<SourceList onShow={onShow} />
			</SidebarHeader>
			<SidebarContent>
				<SidebarGroup>
					<SidebarMenu>
						<SidebarMenuItem>
							<SidebarMenuButton
								isActive={pathname === '/logs'}
								href="/logs"
								tooltip={<TooltipLabel label="Logs" shortcut={shortcuts.logs} />}
							>
								<FolderSyncIcon />
								<span>Logs</span>
							</SidebarMenuButton>
							<ShortcutHint shortcut={shortcuts.logs} />
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton isActive={pathname === '/tuning'} href="/tuning" tooltip="Tuning">
								<SlidersHorizontalIcon />
								<span>Tuning</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
						<SidebarMenuItem>
							<SidebarMenuButton isActive={pathname === '/cloud'} href="/cloud" tooltip="Cloud">
								<CloudIcon />
								<span>Cloud</span>
							</SidebarMenuButton>
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarGroup>
				<SidebarDashboards />
			</SidebarContent>
			<AppSidebarFooter expanded={expanded} closing={closing} onShow={onShow} />
		</>
	);
}
