import { LinkProvider } from '@astryxdesign/core/Link';
import * as stylex from '@stylexjs/stylex';
import { Outlet, createRootRoute, useMatches } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import FileQuestionMarkIcon from 'lucide-react/icons/file-question-mark';
import { frameStyles as styles } from '@/app-frame-styles';
import { useGlobalShortcuts } from '@/commands/app-commands';
import { AppSidebar } from '@/sidebar/app-sidebar';
import { useVideoExport } from '@/desktop/video-export';
import { CloudProvider } from '@/cloud/cloud-background';
import { CommandPaletteDialog } from '@/commands/command-palette';
import { KeyboardShortcutsDialog } from '@/commands/keyboard-shortcuts-dialog';
import { AboutDialog } from '@/components/about-dialog';
import { CrashScreen } from '@/components/crash-screen';
import { DragProvider } from '@/components/drag-provider';
import { OpenLogUrlDialog } from '@/components/open-log-url-dialog';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { RouterLink } from '@/components/router-link';
import { LogDropOverlay } from '@/components/log-drop-overlay';
import { embedded } from '@/embed/mode';
import { useEmbedParts } from '@/embed/options';
import { useSwipeToOpen } from '@/hooks/use-swipe-to-open';
import { useMobileLayout } from '@/lib/mobile-layout';
import { overlayTitleBar, useTrafficLights } from '@/desktop/title-bar';
import { requestSidebarToggle, sidebarAnimationStore, sidebarCollapsedStore } from '@/sidebar/sidebar';
import { queryClient } from '@/storage/listing';
import { TimelineBar } from '@/timeline/timeline-bar';
import { useWindowTitle } from '@/window-title';

export const Route = createRootRoute({
	component: RootLayout,
	errorComponent: CrashScreen,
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

/** Embeds never connect to Cloud, see the embedding spec */
function Cloud({ children }: { children: ReactNode }) {
	return embedded ? children : <CloudProvider>{children}</CloudProvider>;
}

/** Embeds only have About, see the embedding spec */
function AppDialogs() {
	if (embedded) {
		return <AboutDialog />;
	}
	return (
		<>
			<LogDropOverlay />
			<AboutDialog />
			<OpenLogUrlDialog />
			<KeyboardShortcutsDialog />
			<CommandPaletteDialog />
		</>
	);
}

// Embeds only show the parts the host page turns on, see the embedding spec

/** Embeds only show the sidebar as a dashboard switcher, when the host page turns it on */
function SidebarSlot({
	inert,
	mobile,
	hasEntryBrowser,
}: {
	inert: boolean;
	mobile: boolean;
	hasEntryBrowser: boolean;
}) {
	if (!useEmbedParts().sidebar) {
		return null;
	}
	return (
		<div inert={inert} {...stylex.props(styles.contents)}>
			<AppSidebar mobile={mobile} hasEntryBrowser={hasEntryBrowser} />
		</div>
	);
}

/** The timeline bar, which embeds only show when the host page turns it on */
function BottomBar() {
	if (!useEmbedParts().timelineBar) {
		return null;
	}
	return (
		<>
			<TimelineBar />
			<div {...stylex.props(styles.bottomSafeArea)} />
		</>
	);
}

/** Keeps the macOS main area at its last settled size while its visible bounds follow the sidebar and title bar. */
function useSidebarLayout() {
	const trafficLights = useTrafficLights();
	const animation = useSelector(sidebarAnimationStore);
	const collapsed = useSelector(sidebarCollapsedStore);
	const motion = overlayTitleBar && animation !== 'peek' && animation !== 'unpeek' ? animation : undefined;
	const [layoutCollapsed, setLayoutCollapsed] = useState(collapsed);
	if (!motion && layoutCollapsed !== collapsed) {
		setLayoutCollapsed(collapsed);
	}
	const layoutStrip = trafficLights && layoutCollapsed;
	const mainRef = useRef<HTMLElement>(null);
	useLayoutEffect(() => {
		const main = mainRef.current!;
		if (!motion) {
			main.style.removeProperty('scale');
			return;
		}
		// Move only the visible bounds until the last step ends; resizing the panes on every frame stalls WebKit.
		const style = getComputedStyle(main);
		const widthChange = Number(motion === 'collapse') - Number(layoutCollapsed);
		const heightChange = Number(layoutStrip) - Number(trafficLights && motion !== 'leave-strip');
		const widthShift = Number(style.getPropertyValue('--sidebar-width-change').replace('px', ''));
		const heightShift = Number(style.getPropertyValue('--title-bar-strip-offset').replace('px', ''));
		const x = 1 + (widthChange * widthShift) / (main.offsetWidth || 1);
		const y = 1 + (heightChange * heightShift) / (main.offsetHeight || 1);
		main.style.scale = `${x} ${y}`;
	}, [layoutCollapsed, layoutStrip, motion, trafficLights]);

	const layout = overlayTitleBar ? (layoutCollapsed ? 'collapsed' : 'expanded') : undefined;
	return { layout, layoutStrip, mainRef, motion };
}

function RootLayout() {
	useGlobalShortcuts();
	useWindowTitle();
	// Read from the matches the outlet renders, not the resolved location, which lags a navigation until it settles and
	// would mount the new page in the old page's frame, then lay it out again
	const route = useMatches({ select: (matches) => matches.at(-1)?.routeId });
	const dashboard = route === '/dashboards/$dashboardId';
	// Dashboards and Tuning lay out their own panes and entry browser on the frame, other pages are one container
	const panes = dashboard || route === '/tuning';
	const { layout, layoutStrip, mainRef, motion } = useSidebarLayout();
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
				<Cloud>
					{/* Wraps the whole app, so dashboards and panes can be dragged between the sidebar and the main area */}
					<DragProvider>
						<div
							data-app-frame=""
							{...stylex.props(styles.frame, mobile && styles.mobileFrame, !STUDIO_DESKTOP && styles.webFrame)}
						>
							<div data-sidebar-layout={layout} {...stylex.props(styles.body, mobile && styles.mobileBody)}>
								<SidebarSlot inert={exporting} mobile={mobile} hasEntryBrowser={panes} />
								<main
									ref={mainRef}
									data-sidebar-motion={motion}
									{...pageSwipe}
									{...stylex.props(
										styles.main,
										!panes && styles.page,
										mobile && (panes ? styles.mobilePanes : styles.mobilePage),
										layoutStrip && (panes ? styles.belowStripPanes : styles.belowStripPage),
									)}
								>
									<Outlet />
								</main>
							</div>
							{dashboard && !exporting && <BottomBar />}
						</div>
					</DragProvider>
					<AppDialogs />
				</Cloud>
			</QueryClientProvider>
		</LinkProvider>
	);
}
