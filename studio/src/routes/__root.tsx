import { LinkProvider } from '@astryxdesign/core/Link';
import * as stylex from '@stylexjs/stylex';
import { Outlet, createRootRoute, useMatches } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, useLayoutEffect, useRef } from 'react';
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
import { CloseDashboardsDialog } from '@/dashboards/close-dashboards-dialog';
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
			<CloseDashboardsDialog />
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

/**
 * Freezes what's in the panes or the page at the collapsed layout's size, the wider one, see `app-sidebar.css`. Starting
 * to collapse lays the main area out collapsed for a moment to measure it, then starts the sidebar's frame from expanded.
 */
function freezeContent(main: HTMLElement, panes: boolean, collapsing: boolean): void {
	const frame = main.parentElement!.querySelector<HTMLElement>('[data-sidebar-frame]')!;
	// The entry browser keeps its pixel width, which its panel group only sets once it sees the resize, so it's pinned
	// while measuring and the panel beside it takes the rest
	const pinned = collapsing
		? [...main.querySelectorAll<HTMLElement>('[data-panel]:not(:has([data-pane-content]))')].flatMap((panel) =>
				[...panel.parentElement!.querySelectorAll<HTMLElement>(':scope > [data-panel]')].map(
					(element) =>
						[
							element,
							element.style.flex,
							element === panel ? `0 0 ${panel.getBoundingClientRect().width}px` : '1 1 0px',
						] as const,
				),
			)
		: [];
	for (const [panel, , flex] of pinned) {
		panel.style.flex = flex;
	}
	if (collapsing) {
		frame.style.transition = 'none';
	}
	// Measured before any are frozen, so they're laid out once
	const sizes = [...main.querySelectorAll<HTMLElement>(panes ? '[data-pane-content]' : ':scope > *')].map(
		(element) => [element, element.getBoundingClientRect()] as const,
	);
	for (const [element, { width, height }] of sizes) {
		if (width > 0) {
			element.dataset['sidebarFrozen'] = '';
			element.style.cssText += `width: ${width}px; height: ${height}px;`;
		}
	}
	for (const [panel, flex] of pinned) {
		panel.style.flex = flex;
	}
	if (collapsing) {
		frame.style.inlineSize = 'var(--sidebar-width)';
		frame.getBoundingClientRect();
		frame.style.removeProperty('inline-size');
		frame.style.removeProperty('transition');
	}
}

function unfreezeContent(main: HTMLElement): void {
	for (const element of main.querySelectorAll<HTMLElement>('[data-sidebar-frozen]')) {
		delete element.dataset['sidebarFrozen'];
		element.style.removeProperty('width');
		element.style.removeProperty('height');
	}
}

/**
 * The macOS main area resizes with the sidebar while what's in it keeps one size, so widgets are laid out again once,
 * when collapsing starts or expanding ends. Laying them out again on every frame stalls WebKit.
 */
function useSidebarLayout(panes: boolean) {
	const trafficLights = useTrafficLights();
	const animation = useSelector(sidebarAnimationStore);
	const collapsed = useSelector(sidebarCollapsedStore);
	const motion = overlayTitleBar && (animation === 'collapse' || animation === 'expand') ? animation : undefined;
	const mainRef = useRef<HTMLElement>(null);
	const moving = useRef(false);
	useLayoutEffect(() => {
		const main = mainRef.current!;
		if (!motion) {
			unfreezeContent(main);
		} else if (!moving.current) {
			// Toggling again partway through keeps the sizes, which are the collapsed layout's either way
			freezeContent(main, panes, motion === 'collapse');
		}
		moving.current = motion !== undefined;
	}, [motion, panes]);

	return {
		body: {
			// The title bar is over the main area once collapsed, and the notch for it stays while expanding shrinks it away
			'data-title-bar-overlay': trafficLights && collapsed ? '' : undefined,
			'data-title-bar-notches': trafficLights && (collapsed || motion !== undefined) ? '' : undefined,
		},
		// Pages are in the top left, dashboards and Tuning notch their top left pane
		main: { ref: mainRef, 'data-sidebar-motion': motion, 'data-title-bar-notch': panes ? undefined : '' },
	};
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
	const sidebarLayout = useSidebarLayout(panes);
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
							<div {...sidebarLayout.body} {...stylex.props(styles.body, mobile && styles.mobileBody)}>
								<SidebarSlot inert={exporting} mobile={mobile} hasEntryBrowser={panes} />
								<main
									{...sidebarLayout.main}
									{...pageSwipe}
									{...stylex.props(
										styles.main,
										!panes && styles.page,
										mobile && (panes ? styles.mobilePanes : styles.mobilePage),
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
