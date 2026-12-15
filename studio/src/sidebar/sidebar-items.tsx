import { useSelector } from '@tanstack/react-store';
import { useConvexConnectionState } from 'convex/react';
import { useEffect, useState } from 'react';
import CloudOffIcon from 'lucide-react/icons/cloud-off';
import CloudCheckIcon from 'lucide-react/icons/cloud-check';
import { cloudAccountStore } from '@/cloud/session';
import { TextMorph } from '@/components/text-morph';
import { useOnline } from '@/lib/use-online';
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
							<CloudButton active={pathname === '/cloud'} />
						</SidebarMenuItem>
					</SidebarMenu>
				</SidebarGroup>
				<SidebarDashboards />
			</SidebarContent>
			<AppSidebarFooter expanded={expanded} closing={closing} onShow={onShow} />
		</>
	);
}

function CloudButton({ active }: { active: boolean }) {
	const linked = useSelector(cloudAccountStore, (account) => account !== null);
	return linked && !STUDIO_SYSTEMCORE ? <LinkedCloudButton active={active} /> : <CloudLink active={active} />;
}

function LinkedCloudButton({ active }: { active: boolean }) {
	const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState();
	const online = useOnline();
	const connected = online && isWebSocketConnected;
	const [showStatus, setShowStatus] = useState(false);
	useEffect(() => {
		// Skip a normal startup and briefly confirm recovery after a visible outage.
		const timer = setTimeout(() => setShowStatus(!connected), connected ? 3000 : 1000);
		return () => clearTimeout(timer);
	}, [connected]);
	const connecting = hasEverConnected ? 'Reconnecting…' : 'Connecting…';
	const status = connected ? 'Connected' : online ? connecting : 'Disconnected';
	return <CloudLink active={active} status={status} showStatus={showStatus} />;
}

function CloudLink({ active, status, showStatus = false }: { active: boolean; status?: string; showStatus?: boolean }) {
	const connected = status === 'Connected';
	const label = showStatus ? `Cloud, ${status}` : 'Cloud';
	return (
		<SidebarMenuButton isActive={active} href="/cloud" tooltip={label} aria-label={label}>
			<span data-cloud-icon="" aria-hidden="true">
				<CloudIcon data-visible={!showStatus} />
				{status !== undefined && (
					<>
						<CloudOffIcon data-visible={showStatus && !connected} color="var(--color-icon-warning)" />
						<CloudCheckIcon data-visible={showStatus && connected} color="var(--color-icon-success)" />
					</>
				)}
			</span>
			<span>Cloud</span>
			{status !== undefined && (
				<span role="status" aria-hidden={!showStatus} data-cloud-label={connected ? 'connected' : 'offline'}>
					<TextMorph as="span" key={showStatus ? 'shown' : 'hidden'}>
						{showStatus ? status : 'Connected'}
					</TextMorph>
				</span>
			)}
		</SidebarMenuButton>
	);
}
