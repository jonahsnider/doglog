import { Spinner } from '@astryxdesign/core/Spinner';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { useLocation } from '@tanstack/react-router';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import CircleArrowUpIcon from 'lucide-react/icons/circle-arrow-up';
import DownloadIcon from 'lucide-react/icons/download';
import KeyboardIcon from 'lucide-react/icons/keyboard';
import SearchIcon from 'lucide-react/icons/search';
import SettingsIcon from 'lucide-react/icons/settings';
import { fade, groups } from 'torph';
import { words } from 'torph/plugins/words';
import { WhatsNewCard } from '@/changelog/whats-new-card';
import { shortcuts } from '@/commands/commands';
import { commandPaletteOpen } from '@/commands/command-palette-handle';
import { keyboardShortcutsDialogOpen } from '@/commands/keyboard-shortcuts-dialog-handle';
import { TextMorph } from '@/components/text-morph';
import { TooltipLabel } from '@/components/tooltip-label';
import { DownloadMenu } from '@/desktop/download-button';
import { useMediaQuery } from '@/hooks/use-media-query';
import { isMobileDevice } from '@/lib/mobile-layout';
import { useInstalledWebApp } from '@/lib/web-install';
import { useSidebar } from '@/sidebar/sidebar-context';
import { SidebarInstall } from '@/sidebar/sidebar-install';
import { SidebarFooter, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from '@/sidebar/sidebar-ui';
import {
	advanceUpdate,
	isUpdateBusy,
	type UpdateState,
	updateLabel,
	useUpdate,
	useUpdateDownloadPercent,
} from '@/updater';

/**
 * Rows only shown while the sidebar is expanded. On devices with hover they're hidden until the sidebar is hovered or
 * in use, keeping their space so the dashboards don't move, see `sidebar-ui.css`.
 */
const expandedRow = { 'data-expanded-row': '' };

export function AppSidebarFooter({
	expanded,
	closing,
	onShow,
}: {
	expanded: boolean;
	closing: boolean;
	onShow: () => void;
}) {
	// Follows navigations as soon as they start, like the dashboards
	const pathname = useLocation({ select: (location) => location.pathname });
	const { isMobile } = useSidebar();
	// Only tablets get the button, since computers have the shortcut
	const showCommandPalette = useMediaQuery('(pointer: coarse)') && !isMobile;
	const update = useUpdate();
	return (
		<SidebarFooter>
			<WhatsNewCard onShow={onShow} />
			{(expanded || update) && (
				<SidebarMenu data-footer-actions="">
					{expanded && (
						<>
							{showCommandPalette && (
								<SidebarMenuItem {...expandedRow} inert={closing}>
									<Tooltip
										content={<TooltipLabel label="Command palette" shortcut={shortcuts.commandPalette} />}
										placement="end"
									>
										<SidebarMenuButton size="sm" onClick={() => commandPaletteOpen.set(true)}>
											<SearchIcon />
											<span>Command palette</span>
										</SidebarMenuButton>
									</Tooltip>
								</SidebarMenuItem>
							)}
							{!isMobile && (
								<>
									<SidebarMenuItem {...expandedRow} inert={closing}>
										<Tooltip
											content={<TooltipLabel label="Keyboard shortcuts" shortcut={shortcuts.keyboardShortcuts} />}
											placement="end"
										>
											<SidebarMenuButton size="sm" onClick={() => keyboardShortcutsDialogOpen.set(true)}>
												<KeyboardIcon />
												<span>Keyboard shortcuts</span>
											</SidebarMenuButton>
										</Tooltip>
									</SidebarMenuItem>
									{!STUDIO_SYSTEMCORE && !STUDIO_NATIVE && <SidebarDownload closing={closing} />}
								</>
							)}
							{!STUDIO_SYSTEMCORE && !STUDIO_NATIVE && isMobileDevice() && <SidebarInstall closing={closing} />}
						</>
					)}
					{update && <SidebarUpdate state={update} />}
					{expanded && (
						<SidebarMenuItem {...expandedRow} inert={closing}>
							<Tooltip content={<TooltipLabel label="Settings" shortcut={shortcuts.settings} />} placement="end">
								<SidebarMenuButton
									size="sm"
									isActive={pathname === '/settings' || pathname === '/settings/extensions'}
									href="/settings"
								>
									<SettingsIcon />
									<span>Settings</span>
								</SidebarMenuButton>
							</Tooltip>
						</SidebarMenuItem>
					)}
				</SidebarMenu>
			)}
		</SidebarFooter>
	);
}

function SidebarUpdate({ state }: { state: UpdateState }) {
	const downloadPercent = useUpdateDownloadPercent();
	const busy = isUpdateBusy(state);
	const label = updateLabel(state);
	const progress = state.phase === 'downloading' && downloadPercent !== undefined ? `${downloadPercent}%` : undefined;
	return (
		<SidebarMenuItem>
			<Tooltip content={<TooltipLabel label={label} shortcut={shortcuts.update} />} placement="end">
				<SidebarMenuButton
					size="sm"
					disabled={busy}
					aria-label={progress === undefined ? label : `${label} ${progress}`}
					data-update-ready=""
					onClick={() => void advanceUpdate(state.update)}
				>
					{busy ? <Spinner size="sm" aria-hidden /> : <CircleArrowUpIcon color="var(--color-icon-accent)" />}
					<TextMorph plugins={[words(), groups(), fade()]}>{label}</TextMorph>
				</SidebarMenuButton>
			</Tooltip>
			{progress !== undefined && (
				<SidebarMenuBadge aria-hidden>
					<TextMorph as="span">{progress}</TextMorph>
				</SidebarMenuBadge>
			)}
		</SidebarMenuItem>
	);
}

function SidebarDownload({ closing }: { closing: boolean }) {
	const installed = useInstalledWebApp();
	if (installed || isMobileDevice()) {
		return null;
	}
	return (
		<SidebarMenuItem {...expandedRow} inert={closing}>
			<DownloadMenu
				renderTrigger={(trigger) => (
					<SidebarMenuButton size="sm" {...trigger}>
						<DownloadIcon />
						<span>Download app</span>
						<ChevronDownIcon data-end-icon="" />
					</SidebarMenuButton>
				)}
			/>
		</SidebarMenuItem>
	);
}
