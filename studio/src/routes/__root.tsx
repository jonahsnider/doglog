import { LinkProvider } from '@astryxdesign/core/Link';
import {
	borderVars,
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	shadowVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { Outlet, createRootRoute, useMatchRoute } from '@tanstack/react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { useSelector } from '@tanstack/react-store';
import FileQuestionMarkIcon from 'lucide-react/icons/file-question-mark';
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

const styles = stylex.create({
	frame: {
		'--sidebar-width': '17.25rem',
		'--sidebar-width-icon': '2.625rem',
		display: 'flex',
		flexDirection: 'column',
		height: '100svh',
		// The frame's background fills the top safe area. The body and timeline handle the sides themselves.
		paddingTop: 'env(safe-area-inset-top)',
		backgroundColor: colorVars['--color-background-body'],
	},
	// Keep the dashboard above the home indicator even when there is no timeline.
	bottomSafeArea: { height: 'env(safe-area-inset-bottom)', flexShrink: 0 },
	mobileFrame: {
		height: '100dvh',
	},
	// Gives iOS an opaque top edge to extend into the status bar instead of blurring over the app
	webFrame: {
		position: {
			default: null,
			'@media (display-mode: standalone)': { '@supports (-webkit-touch-callout: none)': 'sticky' },
		},
		top: { default: null, '@media (display-mode: standalone)': { '@supports (-webkit-touch-callout: none)': 0 } },
	},
	body: {
		display: 'flex',
		flex: 1,
		minHeight: 0,
		paddingRight: 'env(safe-area-inset-right)',
		paddingLeft: 'env(safe-area-inset-left)',
	},
	// The top bar, pages, and panes keep their own content out of the sides' safe areas instead, so their backgrounds reach
	// the screen's edges in landscape
	mobileBody: {
		flexDirection: 'column',
		paddingRight: 0,
		paddingLeft: 0,
	},
	contents: {
		display: 'contents',
	},
	main: {
		position: 'relative',
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
		width: '100%',
		minWidth: 0,
		// Overlays opened with nothing focused, ex. the command palette from its shortcut, return focus here when they
		// close, and a ring around the whole page doesn't show where anything is
		outline: 'none',
	},
	// Pages have a gap around them, dashboards have it inside. Bordered and raised like panes, which are `Card`s
	page: {
		margin: '0.375rem',
		overflow: 'hidden',
		borderWidth: borderVars['--border-width'],
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-surface'],
		boxShadow: shadowVars['--shadow-low'],
	},
	// Panes fill the screen's width themselves, see `PhonePanes`
	mobilePanes: {
		minHeight: 0,
	},
	// Fills the screen below the top bar like a native app's content, a gap and corners can't follow the screen's rounded
	// corners since CSS doesn't report them
	mobilePage: {
		width: 'auto',
		minHeight: 0,
		margin: 0,
		paddingBottom: 'env(safe-area-inset-bottom, 0px)',
		paddingRight: 'env(safe-area-inset-right)',
		paddingLeft: 'env(safe-area-inset-left)',
		borderWidth: 0,
		borderRadius: 0,
		boxShadow: 'none',
	},
	// Below the title bar's strip, lined up with the rail
	belowStripPanes: {
		marginTop: '2.25rem',
	},
	belowStripPage: {
		marginTop: '2.625rem',
	},
	// Moves below the strip before the sidebar collapses, and back up after it expands
	animated: {
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionProperty: 'margin',
		transitionTimingFunction: easeVars['--ease-move'],
	},
});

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
