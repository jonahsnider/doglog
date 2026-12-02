import { LinkProvider } from '@astryxdesign/core/Link';
import * as stylex from '@stylexjs/stylex';
import { Outlet, createRootRoute, useMatchRoute } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSelector } from '@tanstack/react-store';
import FileQuestionMarkIcon from 'lucide-react/icons/file-question-mark';
import { frameStyles as styles } from '@/app-frame-styles';
import { useGlobalShortcuts } from '@/commands/app-commands';
import { AppSidebar } from '@/sidebar/app-sidebar';
import { useVideoExport } from '@/desktop/video-export';
import { CloudProvider } from '@/cloud/cloud-background';
import { CommandPaletteDialog } from '@/commands/command-palette';
import { KeyboardShortcutsDialog } from '@/commands/keyboard-shortcuts-dialog';
import { AboutDialog } from '@/components/about-dialog';
import { DragProvider } from '@/components/drag-provider';
import { OpenLogUrlDialog } from '@/components/open-log-url-dialog';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { RouterLink } from '@/components/router-link';
import { LogDropOverlay } from '@/components/log-drop-overlay';
import { flushPendingToasts } from '@/components/toast';
import { Toasts } from '@/components/toasts';
import { useSwipeToOpen } from '@/hooks/use-swipe-to-open';
import { useMobileLayout } from '@/lib/mobile-layout';
import { useTitleBarStrip } from '@/desktop/title-bar';
import { requestSidebarToggle, sidebarAnimationStore } from '@/sidebar/sidebar';
import { queryClient } from '@/storage/listing';
import { TimelineBar } from '@/timeline/timeline-bar';
import { useWindowTitle } from '@/window-title';

export const Route = createRootRoute({
	component: RootLayout,
	notFoundComponent: NotFound,
});

function NotFound() {
	return (
		<PageEmptyState
			icon={<FileQuestionMarkIcon />}
			title="Page not found"
			description="This link may be broken, or the page may have moved."
			actions={<BackToDashboards />}
		/>
	);
}

function RootLayout() {
	useGlobalShortcuts();
	useWindowTitle();
	const matchRoute = useMatchRoute();
	const dashboard = matchRoute({ to: '/dashboards/$dashboardId' }) !== false;
	// Dashboards and Tuning lay out their own panes and entry browser on the frame, other pages are one container
	const panes = dashboard || matchRoute({ to: '/tuning' }) !== false;
	const strip = useTitleBarStrip();
	const animation = useSelector(sidebarAnimationStore);
	const exporting = useVideoExport() !== undefined;
	const mobile = useMobileLayout();
	const pageSwipe = useSwipeToOpen(
		mobile && !panes
			? (dx) => {
					if (dx > 0) {
						requestSidebarToggle();
					}
				}
			: undefined,
	);

	return (
		<LinkProvider component={RouterLink}>
			<QueryClientProvider client={queryClient}>
				<CloudProvider>
					{/* Wraps the whole app, so dashboards and panes can be dragged between the sidebar and the main area */}
					<DragProvider>
						<div
							data-app-frame=""
							{...stylex.props(styles.frame, mobile && styles.mobileFrame, !STUDIO_DESKTOP && styles.webFrame)}
						>
							<div {...stylex.props(styles.body, mobile && styles.mobileBody)}>
								<div inert={exporting} {...stylex.props(styles.contents)}>
									<AppSidebar mobile={mobile} hasEntryBrowser={panes} />
								</div>
								<main
									{...pageSwipe}
									{...stylex.props(
										styles.main,
										!panes && styles.page,
										mobile && (panes ? styles.mobilePanes : styles.mobilePage),
										strip && (panes ? styles.belowStripPanes : styles.belowStripPage),
										animation !== undefined && styles.animated,
									)}
								>
									<Outlet />
								</main>
							</div>
							{dashboard && !exporting && (
								<>
									<TimelineBar />
									<div {...stylex.props(styles.bottomSafeArea)} />
								</>
							)}
						</div>
					</DragProvider>
					<LogDropOverlay />
					<AboutDialog />
					<OpenLogUrlDialog />
					<KeyboardShortcutsDialog />
					<CommandPaletteDialog />
					<Toasts onReady={flushPendingToasts} />
				</CloudProvider>
			</QueryClientProvider>
		</LinkProvider>
	);
}
