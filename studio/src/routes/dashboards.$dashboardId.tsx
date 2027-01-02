import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { useDragDropMonitor } from '@dnd-kit/react';
import * as stylex from '@stylexjs/stylex';
import { useHotkey } from '@tanstack/react-hotkeys';
import { Navigate, createFileRoute, useLocation } from '@tanstack/react-router';
import { Activity, useEffect, useState } from 'react';
import { Group, Panel } from 'react-resizable-panels';
import { shortcuts } from '@/commands/commands';
import { DashboardSplitZones } from '@/dashboards/dashboard-drag';
import { DashboardPanes } from '@/dashboards/dashboard-panes';
import { canCaptureDashboard, copyImage, dashboardCaptureTarget } from '@/desktop/capture';
import { useVideoExport } from '@/desktop/video-export';
import { getEntry } from '@/data/data-store';
import { VideoExportBar } from '@/timeline/video-export-bar';
import { EntryBrowser } from '@/entries/entry-browser';
import { useEmbedParts } from '@/embed/options';
import { DashboardComputedEntries } from '@/computed/computed-section';
import { TimelineBar } from '@/timeline/timeline-bar';
import { type Dashboard, getDashboard, getSidebarRows, useDashboards } from '@/dashboards/dashboards';
import { expandFolders, folderPath } from '@/dashboards/folders';
import { isPaneDrag } from '@/panes/drag';
import { panes } from '@doglog/dashboards/panes/layout';
import { minNodeSize } from '@/panes/pane-size';
import { setViewedDashboard } from '@/sharing/presence';
import { prerenderedDashboard } from '@/dashboards/prerender';
import { useSelector } from '@tanstack/react-store';
import { useNamePrompt } from '@/sharing/name-prompt';
import { resolveBindings, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { preloadField3d } from '@/widgets/field/load-3d';
import { fieldSeason } from '@/widgets/field/seasons';
import { useMobileLayout } from '@/lib/mobile-layout';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { getWidgetType } from '@/widgets/registry';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';
import './dashboards.$dashboardId.css';

const styles = stylex.create({
	fill: { height: '100%' },
	movingPane: { pointerEvents: 'none' },
	column: { display: 'flex', flexDirection: 'column', height: '100%' },
	previewTimeline: { display: 'contents' },
	capture: {
		display: 'flex',
		flex: 1,
		flexDirection: 'column',
		minHeight: 0,
		paddingInlineStart: spacingVars['--spacing-1-5'],
		paddingTop: spacingVars['--spacing-1-5'],
	},
	edgeCapture: {
		paddingInlineStart: 0,
		paddingTop: 0,
	},
	edgePanes: {
		marginBottom: 0,
	},
	panes: {
		position: 'relative',
		isolation: 'isolate',
		flex: 1,
		minWidth: 0,
		minHeight: 0,
		marginBottom: spacingVars['--spacing-1-5'],
	},
});

declare module '@tanstack/react-router' {
	interface HistoryState {
		/** The page a new dashboard was opened from, which closing it returns to */
		opener?: { pathname: string; dashboardId?: string };
	}
}

/** The options of each of the dashboard's `kind` widgets in 3D */
function widgets3d(dashboard: Dashboard, kind: 'field' | 'robot'): OptionValues[] {
	const type = getWidgetType(kind)!;
	return panes(dashboard.layout).flatMap(({ widget }) => {
		if (widget?.type !== kind) {
			return [];
		}
		const options = optionValues(type, widget, resolveBindings(type, widgetBindings(widget), getEntry));
		return options['view'] === '3d' ? [options] : [];
	});
}

const has3dWidget = (dashboard: Dashboard, kind: 'field' | 'robot') => widgets3d(dashboard, kind).length > 0;

export const Route = createFileRoute('/dashboards/$dashboardId')({
	loader: async ({ params }) => {
		const dashboard = getDashboard(params.dashboardId);
		if (dashboard) {
			for (const season of new Set(widgets3d(dashboard, 'field').map((options) => fieldSeason(options['season'])))) {
				if (season) {
					preloadField3d(season);
				}
			}
			const loaders = new Set(
				panes(dashboard.layout).map(({ widget }) => widget && getWidgetType(widget.type)?.preload),
			);
			await Promise.all([...loaders].flatMap((load) => (load ? [load()] : [])));
		}
	},
	component: DashboardView,
});

/** The first dashboard still open below a closed one, or above it if there's none. Others may have closed with it. */
function closestOpen(id: string, before: readonly Dashboard[], after: readonly Dashboard[]): Dashboard | undefined {
	const index = before.findIndex((dashboard) => dashboard.id === id);
	if (index === -1) {
		return undefined;
	}
	const open = new Set(after.map((dashboard) => dashboard.id));
	return (
		before.slice(index).find((dashboard) => open.has(dashboard.id)) ??
		before.slice(0, index).findLast((dashboard) => open.has(dashboard.id))
	);
}

function DashboardView() {
	const { dashboardId } = Route.useParams();
	const dashboards = useDashboards();
	const dashboard = dashboards.find((other) => other.id === dashboardId);
	// Remembered so closing this dashboard can select the one below it in the sidebar, or the page it was opened from,
	// since the location changes while navigating there
	const [lastDashboards, setLastDashboards] = useState(dashboards);
	const currentOpener = useLocation({ select: (location) => location.state.opener });
	const [opener, setOpener] = useState(currentOpener);
	// While a pane is moved, other panes are only drop targets. Without pointer events they can't be hovered, and dnd-kit
	// doesn't auto-scroll them when the pointer nears their edges, since it scrolls the element under the pointer.
	const [movingPane, setMovingPane] = useState(false);
	useDragDropMonitor({
		onDragStart: ({ operation }) => setMovingPane(isPaneDrag(operation.source)),
		onDragEnd: () => setMovingPane(false),
	});
	// Opening a dashboard in a collapsed folder, ex. from the command palette, shows it in the sidebar
	useEffect(() => {
		const { local, shared } = getSidebarRows();
		expandFolders(folderPath([...local, ...shared], dashboardId));
	}, [dashboardId]);
	// Others in a shared dashboard see this window in it
	useEffect(() => {
		setViewedDashboard(dashboardId);
		return () => setViewedDashboard(undefined);
	}, [dashboardId]);
	useNamePrompt(dashboard?.shared === true);
	if (dashboard && dashboards !== lastDashboards) {
		setLastDashboards(dashboards);
	}
	if (dashboard && currentOpener !== opener) {
		setOpener(currentOpener);
	}

	if (!dashboard) {
		// Like closing a browser tab before going anywhere else, return to the page it was opened from
		if (opener && (opener.dashboardId === undefined || dashboards.some((other) => other.id === opener.dashboardId))) {
			return <Navigate to={opener.pathname} replace />;
		}

		// Like closing a browser tab, select the next dashboard, or the previous one if this was the last
		const neighbor = closestOpen(dashboardId, lastDashboards, dashboards);
		if (neighbor) {
			return <Navigate to="/dashboards/$dashboardId" params={{ dashboardId: neighbor.id }} replace />;
		}

		return <Navigate to="/" replace />;
	}

	return (
		<div {...stylex.props(styles.fill, movingPane && styles.movingPane)}>
			{/* Visible so panes' shadows aren't cut off at the dashboard's edges */}
			<Group orientation="horizontal" {...stylex.props(styles.fill)} style={{ overflow: 'visible' }}>
				{/* Widening the entry browser stops at the panes' minimum size on desktop, where the window is kept big enough for
				    it. A smaller browser window shrinks the panes before the entry browser. */}
				<Panel minSize={STUDIO_DESKTOP ? minNodeSize(dashboard.layout, 'row') : '7rem'} style={{ overflow: 'visible' }}>
					<PanesColumn dashboard={dashboard} dashboards={dashboards} />
				</Panel>
				<DashboardEntryBrowser dashboard={dashboard} />
			</Group>
			<DashboardComputedEntries dashboardId={dashboard.id} />
		</div>
	);
}

/** Embeds only show the entry browser when the host page turns it on, see the embedding spec */
function DashboardEntryBrowser({ dashboard }: { dashboard: Dashboard }) {
	return useEmbedParts().entryBrowser ? <EntryBrowser dashboard={dashboard} /> : null;
}

function PanesColumn({ dashboard, dashboards }: { dashboard: Dashboard; dashboards: readonly Dashboard[] }) {
	const exporting = useVideoExport()?.dashboardId === dashboard.id;
	const frameless = useEmbedParts().frameless && dashboard.layout.kind === 'pane';
	// The native apps draw their own panes over the same area, however wide it is.
	const edgeToEdge = useMobileLayout() || frameless || import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1';
	const [recent, setRecent] = useState({ active: dashboard.id, parked: undefined as string | undefined });
	if (recent.active !== dashboard.id) {
		const previous = dashboards.find(({ id }) => id === recent.active);
		const parked =
			previous && (has3dWidget(previous, 'field') || has3dWidget(previous, 'robot')) ? previous.id : recent.parked;
		// More than one inactive layout can hold too many WebGL contexts. Keep only the most recent 3D layout.
		setRecent({ active: dashboard.id, parked: parked === dashboard.id ? undefined : parked });
	}
	const parked = dashboards.find(({ id }) => id === recent.parked);
	// Rendered hidden while its sidebar link is hovered or focused, so opening it only shows it. Its panes don't mount, ex.
	// start WebGL, until they're shown.
	const prerenderedId = useSelector(prerenderedDashboard);
	const prerendered = dashboards.find(({ id }) => id === prerenderedId && id !== dashboard.id && id !== parked?.id);
	useHotkey(
		shortcuts.copyDashboardImage,
		(event) => {
			if (!STUDIO_DESKTOP || event.defaultPrevented || window.getSelection()?.isCollapsed === false) {
				return;
			}
			const target = dashboardCaptureTarget(dashboard.id);
			if (target) {
				event.preventDefault();
				void copyImage(target);
			}
		},
		// Run after widgets' document shortcuts, such as copying a field position.
		{
			enabled: canCaptureDashboard(dashboard),
			target: window,
			ignoreInputs: true,
			preventDefault: false,
			stopPropagation: false,
			requireReset: true,
		},
	);

	return (
		<div {...stylex.props(styles.column)}>
			{/* Shown with capture styling in video export mode, so the preview looks like the video */}
			<div
				data-capture-dashboard={dashboard.id}
				data-frameless={frameless || undefined}
				data-capturing={exporting ? '' : undefined}
				{...stylex.props(styles.capture, edgeToEdge && styles.edgeCapture)}
			>
				<section aria-label="Panes" {...stylex.props(styles.panes, edgeToEdge && styles.edgePanes)}>
					{[dashboard, parked, prerendered]
						.filter((item) => item !== undefined)
						.map((item) => (
							<Activity key={item.id} mode={item.id === dashboard.id ? 'visible' : 'hidden'}>
								<DashboardPanes dashboard={item} parked={item.id !== dashboard.id} />
							</Activity>
						))}
					<DashboardSplitZones dashboard={dashboard} />
				</section>
				{/* Slides in as the window's timeline slides out, see `RootLayout`. Styled like a capture until it's gone. */}
				{STUDIO_DESKTOP && (
					<div data-capturing="" {...stylex.props(styles.previewTimeline)}>
						<TimelineBar hidden={!exporting} />
					</div>
				)}
			</div>
			{STUDIO_DESKTOP && <VideoExportBar dashboard={dashboard} />}
		</div>
	);
}
