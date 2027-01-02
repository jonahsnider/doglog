import { ExtensionShortcuts } from '@/extensions/command-shortcuts';
import { useExtensionPage } from '@/extensions/pages';
import { LinkProvider } from '@astryxdesign/core/Link';
import * as stylex from '@stylexjs/stylex';
import { Outlet, createRootRoute, useMatches, redirect } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSelector } from '@tanstack/react-store';
import { type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import FileQuestionMarkIcon from 'lucide-react/icons/file-question-mark';
import { frameStyles as styles } from '@/app-frame-styles';
import { useGlobalShortcuts } from '@/commands/app-commands';
import { AppSidebar } from '@/sidebar/app-sidebar';
import { useVideoExport } from '@/desktop/video-export';
import { CloudLayout } from '@/embed/ios-cloud-layout';
import { CloudProvider } from '@/cloud/cloud-background';
import { CommandPaletteDialog } from '@/commands/command-palette';
import { KeyboardShortcutsDialog } from '@/commands/keyboard-shortcuts-dialog';
import { AboutDialog } from '@/components/about-dialog';
import { CrashScreen } from '@/components/crash-screen';
import { DragProvider } from '@/components/drag-provider';
import { HootNotice } from '@/components/hoot-notice';
import { OpenLogUrlDialog } from '@/components/open-log-url-dialog';
import { CloseDashboardsDialog } from '@/dashboards/close-dashboards-dialog';
import { SimulatorSwitchDialog } from '@/simulator/switch-dialog';
import { GradleChangesDialog } from '@/simulator/gradle-changes-dialog';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { RouterLink } from '@/components/router-link';
import { LogDropOverlay } from '@/components/log-drop-overlay';
import { ExtensionConfirmation } from '@/extensions/extension-confirmation';
import { ParserChooser } from '@/extensions/parser-chooser';
import { embedded, iosCloud } from '@/embed/mode';
import { useEmbedParts } from '@/embed/options';
import { useDrawerSwipeArea } from '@/hooks/use-drawer-swipe';
import { useMergedRefs } from '@astryxdesign/core/hooks';
import { useMobileLayout } from '@/lib/mobile-layout';
import { overlayTitleBar, useTrafficLights } from '@/desktop/title-bar';
import { sidebarAnimationStore, sidebarCollapsedStore } from '@/sidebar/sidebar';
import { queryClient } from '@/storage/listing';
import { TimelineBar } from '@/timeline/timeline-bar';
import { useWindowTitle } from '@/window-title';

export const Route = createRootRoute({
	beforeLoad: ({ location }) =>
		STUDIO_SYSTEMCORE && /^\/(connect-agent|desktop-sign-in|shared|runs|logs\/.+)(\/|$)/u.test(location.pathname)
			? redirect({ to: '/cloud', replace: true })
			: undefined,
	component: iosCloud ? CloudLayout : RootLayout,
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

function Cloud({ children }: { children: ReactNode }) {
	return STUDIO_SYSTEMCORE || embedded ? children : <CloudProvider>{children}</CloudProvider>;
}

function AppDialogs() {
	if (embedded) {
		return <AboutDialog />;
	}
	return (
		<>
			<LogDropOverlay />
			<AboutDialog />
			<OpenLogUrlDialog />
			{!STUDIO_SYSTEMCORE && !iosCloud && <ExtensionConfirmation />}
			{!STUDIO_SYSTEMCORE && !iosCloud && <ParserChooser />}
			<CloseDashboardsDialog />
			{STUDIO_DESKTOP && <GradleChangesDialog />}
			{!STUDIO_SYSTEMCORE && <SimulatorSwitchDialog />}
			<KeyboardShortcutsDialog />
			<CommandPaletteDialog />
		</>
	);
}

/** Embeds only show the sidebar as a dashboard switcher, when the host page turns it on */
function SidebarSlot({ inert, mobile }: { inert: boolean; mobile: boolean }) {
	const slot = useRef<HTMLDivElement>(null);
	const pointer = useRef<{ x: number; y: number }>(undefined);
	useEffect(() => {
		const move = ({ clientX, clientY }: PointerEvent) => {
			pointer.current = { x: clientX, y: clientY };
			delete slot.current?.dataset['pointerOver'];
		};
		const leave = () => {
			pointer.current = undefined;
		};
		document.addEventListener('pointermove', move, { passive: true });
		document.documentElement.addEventListener('pointerleave', leave);
		return () => {
			document.removeEventListener('pointermove', move);
			document.documentElement.removeEventListener('pointerleave', leave);
		};
	}, []);
	// WebKit only updates `:hover` when the pointer moves, so a sidebar that stops being inert under a still pointer is
	// marked until it moves, see `sidebar-ui.css`
	useEffect(() => {
		const position = pointer.current;
		const element = slot.current;
		if (!inert && position && element?.contains(document.elementFromPoint(position.x, position.y)) === true) {
			element.dataset['pointerOver'] = '';
		}
	}, [inert]);

	if (!useEmbedParts().sidebar) {
		return null;
	}
	return (
		<div ref={slot} inert={inert} {...stylex.props(styles.contents)}>
			<AppSidebar mobile={mobile} />
		</div>
	);
}

/** The timeline bar, which embeds only show when the host page turns it on. */
function BottomBar({ hidden }: { hidden: boolean }) {
	if (!useEmbedParts().timelineBar) {
		return null;
	}
	return (
		<>
			<TimelineBar hidden={hidden} />
			<div {...stylex.props(styles.bottomSafeArea)} />
		</>
	);
}

/** Briefly lays out the main area at its final size to freeze content while the sidebar moves, see `app-sidebar.css`. */
function freezeContent(main: HTMLElement, panes: boolean): void {
	// Centered pages need the current width on every frame or their headings jump to the final offset.
	if (!panes && main.querySelector('[data-page-scroll]')) {
		return;
	}
	const frame = main.parentElement!.querySelector<HTMLElement>('[data-sidebar-frame]')!;
	// Reading it starts the frame's transition, which is shorter when toggling again partway through
	const from = frame.getBoundingClientRect().width;
	const duration = frame.getAnimations()[0]?.effect?.getTiming().duration;
	// The entry browser keeps its pixel width, which its panel group only sets once it sees the resize, so it's pinned
	// while measuring and the panel beside it takes the rest. Toggling again partway through pins the width it had
	// before the sidebar moved, since its panel group stretches it while the main area resizes.
	const pinned = [...main.querySelectorAll<HTMLElement>('[data-panel]:not(:has([data-pane-content]))')].flatMap(
		(panel) => {
			const width = (panel.dataset['sidebarWidth'] ??= String(panel.getBoundingClientRect().width));
			return [...panel.parentElement!.querySelectorAll<HTMLElement>(':scope > [data-panel]')].map(
				(element) => [element, element.style.flex, element === panel ? `0 0 ${width}px` : '1 1 0px'] as const,
			);
		},
	);
	for (const [panel, , flex] of pinned) {
		panel.style.flex = flex;
	}
	frame.style.transition = 'none';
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
	frame.style.inlineSize = `${from}px`;
	frame.getBoundingClientRect();
	frame.style.removeProperty('inline-size');
	frame.style.removeProperty('transition');
	if (typeof duration === 'number') {
		frame.getAnimations()[0]?.effect?.updateTiming({ duration });
	}
}

/** Unfreezes what's in the panes or the page, and forgets the entry browser's width once the sidebar `settled` */
function unfreezeContent(main: HTMLElement, settled: boolean): void {
	for (const element of main.querySelectorAll<HTMLElement>('[data-sidebar-frozen]')) {
		delete element.dataset['sidebarFrozen'];
		element.style.removeProperty('width');
		element.style.removeProperty('height');
	}
	if (settled) {
		for (const panel of main.querySelectorAll<HTMLElement>('[data-sidebar-width]')) {
			delete panel.dataset['sidebarWidth'];
		}
	}
}

/**
 * The macOS main area resizes with the sidebar while what's in it keeps one size, so widgets are laid out again once,
 * when the sidebar starts moving, and only move after that. Laying them out again on every frame stalls WebKit.
 */
function useSidebarLayout(panes: boolean) {
	const trafficLights = useTrafficLights();
	const animation = useSelector(sidebarAnimationStore);
	const collapsed = useSelector(sidebarCollapsedStore);
	const motion = overlayTitleBar && (animation === 'collapse' || animation === 'expand') ? animation : undefined;
	const mainRef = useRef<HTMLElement>(null);
	const frozenFor = useRef<typeof motion>(undefined);
	useLayoutEffect(() => {
		if (motion === frozenFor.current) {
			return;
		}
		const main = mainRef.current!;
		// Toggling again partway through measures the other layout
		unfreezeContent(main, !motion);
		if (motion) {
			freezeContent(main, panes);
		}
		frozenFor.current = motion;
	}, [motion, panes]);

	return {
		body: {
			// The title bar is over the main area once collapsed, and the notch for it stays while expanding shrinks it away
			'data-title-bar-overlay': trafficLights && collapsed ? '' : undefined,
			'data-title-bar-notches': trafficLights && (collapsed || motion !== undefined) ? '' : undefined,
		},
		// Pages are in the top left, dashboards notch their top left pane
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
	const extensionPage = useExtensionPage(
		useMatches({
			select: (matches) => {
				const match = matches.at(-1);
				return match?.routeId === '/extensions/$extensionId/$pageId/$'
					? `${match.params.extensionId}/${match.params.pageId}`
					: undefined;
			},
		}),
	);
	const timeline = dashboard || extensionPage?.page.timeline === true;
	const sidebarLayout = useSidebarLayout(dashboard);
	const exporting = useVideoExport() !== undefined;
	const mobile = useMobileLayout();
	const swipePage = useDrawerSwipeArea(mobile && !dashboard ? 'start' : undefined);
	const mainRef = useMergedRefs(sidebarLayout.main.ref, swipePage.ref);

	return (
		<LinkProvider component={RouterLink}>
			<QueryClientProvider client={queryClient}>
				<Cloud>
					<ExtensionShortcuts />
					{/* Wraps the whole app, so dashboards and panes can be dragged between the sidebar and the main area */}
					<DragProvider>
						<div
							data-app-frame=""
							{...stylex.props(styles.frame, mobile && styles.mobileFrame, !STUDIO_DESKTOP && styles.webFrame)}
						>
							<div {...sidebarLayout.body} {...stylex.props(styles.body, mobile && styles.mobileBody)}>
								<SidebarSlot inert={exporting} mobile={mobile} />
								<main
									{...sidebarLayout.main}
									{...swipePage}
									ref={mainRef}
									{...stylex.props(
										styles.main,
										!dashboard && styles.page,
										mobile && (dashboard ? styles.mobilePanes : styles.mobilePage),
										timeline && styles.aboveTimeline,
									)}
								>
									<Outlet />
								</main>
							</div>
							{/* Slides out while video export mode slides in its own timeline, see `PanesColumn` */}
							{timeline && <BottomBar hidden={exporting} />}
						</div>
					</DragProvider>
					<AppDialogs />
					<HootNotice />
				</Cloud>
			</QueryClientProvider>
		</LinkProvider>
	);
}
