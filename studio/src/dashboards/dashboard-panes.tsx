import type { Draggable, Droppable } from '@dnd-kit/dom';
import { useDragDropMonitor } from '@dnd-kit/react';
import * as stylex from '@stylexjs/stylex';
import { colorVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Activity, startTransition, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PaneView } from '@/panes/pane-view';
import { dropDashboardEntry } from '@/dashboards/entry-drop';
import { DashboardLayoutContext, getFocusedPane, getZoomedPane, WidgetBodiesShownContext } from '@/dashboards/panes';
import { DashboardLockedContext, useDashboardLocked } from '@/dashboards/lock-ui';
import type { Dashboard } from '@/dashboards/dashboards';
import { type EntryDragData, type EntryDropData, type EntrySectionDropData, entryDragType } from '@/entries/drag';
import { useMinWindowSize } from '@/desktop/window-size';
import { useSize } from '@/hooks/use-size';
import { useSelector } from '@tanstack/react-store';
import { nativePaneIndex, resizedLayout, useMobileLayout } from '@/lib/mobile-layout';
import { PaneNodeView } from '@/panes/docked-panes';
import { type Pane, panes } from '@doglog/dashboards/panes/layout';
import { type PaneHosts, usePaneHosts } from '@/panes/pane-hosts';
import { NativeStandIn } from '@/panes/native-stand-in';
import { type NativeLook, nativeSlide } from '@/panes/native-zoom';
import { paneRects, zoomedPaneRects } from '@/panes/pane-highlights';
import { PanePortal, PaneSlot } from '@/panes/pane-slot';
import { minPaneSizeIn } from '@/panes/pane-size';
import { createSwipes, PaneSwipeContext } from '@/panes/pane-swipe';
import { PhonePanes } from '@/panes/phone-panes';
import { useZoomAnimation } from '@/panes/zoom-animation';

/** The most widgets a dashboard can show in the same frame as its panes, see `DashboardPanes` */
const instantWidgets = 4;

const styles = stylex.create({
	native: { position: 'relative', height: '100%', overflow: 'clip' },
	track: {
		position: 'relative',
		height: '100%',
		left: 'calc(var(--pane-position, 0) * -100%)',
		transitionProperty: 'left',
		transitionDuration: 'var(--pane-duration, 0ms)',
	},
	page: (index: number) => ({
		position: 'absolute',
		left: `${index * 100}%`,
		width: '100%',
		height: '100%',
	}),
	// Matches the corners of the panes the native apps draw
	frame: { backgroundColor: 'var(--native-frame)', '--pane-radius': 'var(--native-pane-radius)' },
	panel: (x: number, y: number, width: number, height: number) => ({
		position: 'absolute',
		left: `${x * 100}%`,
		top: `${y * 100}%`,
		width: `${width * 100}%`,
		height: `${height * 100}%`,
		padding: 3,
	}),
	slidingPanel: {
		transitionProperty: 'left, top, width, height',
		transitionDuration: 'calc(var(--duration-fast-max) * var(--motion-scale))',
		transitionTimingFunction: 'var(--ease-move)',
	},
	// Drawn here behind the native apps' notes and empty panes, so every pane slides in the same frame
	nativePane: {
		height: '100%',
		borderRadius: 'var(--pane-radius)',
		backgroundColor: colorVars['--color-background-surface'],
	},
	hiddenPanel: { visibility: 'hidden' },
	panes: { height: '100%' },
});

/** Whether the native apps draw a pane's content themselves */
function isNativePane({ widget }: Pane): boolean {
	return widget === undefined || widget.type === 'notepad';
}

/** @param parked Whether the dashboard is kept hidden to switch to quickly, see `PanesColumn` */
export function DashboardPanes({ dashboard, parked = false }: { dashboard: Dashboard; parked?: boolean }) {
	const { layout } = dashboard;
	const locked = useDashboardLocked(dashboard);
	const index = useSelector(nativePaneIndex);
	const nativePhone = index !== undefined;

	const focusedPaneId = (index === undefined ? undefined : panes(layout)[index]?.id) ?? getFocusedPane(dashboard).id;
	const phone = useMobileLayout();
	// The native apps place their editors over the same rectangles, even with a sidebar narrowing the web view.
	const nativeSplit = import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1' && layout.kind === 'split';
	const mobile = phone && !nativeSplit;
	// The phone layout shows one pane at a time, so it ignores the zoom while keeping it for the docked layout
	const zoomedPaneId = mobile ? undefined : getZoomedPane(dashboard)?.id;
	const container = useRef<HTMLDivElement>(null);
	const size = useSize(container);
	// Splits in the native apps slide with `movePanes()` instead, since their panes are placed directly
	const zoom = useZoomAnimation(container, layout, nativeSplit ? undefined : zoomedPaneId);
	const slide = useSelector(nativeSlide);
	const zooming = zoom !== undefined;
	// The zoomed pane once it fills the dashboard, which hides the other panes
	const hiddenBy = zooming || slide ? undefined : zoomedPaneId;

	useMinWindowSize(layout, size);
	const minPaneSizes = size && {
		row: minPaneSizeIn(layout, 'row', size.width),
		column: minPaneSizeIn(layout, 'column', size.height),
	};

	// Entries dropped on a widget or one of its entries, from the entry browser or another widget
	useDragDropMonitor<
		EntryDragData | EntryDropData | EntrySectionDropData,
		Draggable<EntryDragData>,
		Droppable<EntryDropData | EntrySectionDropData>
	>({
		onDragEnd: ({ operation, canceled }) => {
			const { source, target } = operation;
			// Entries dropped in the entry browser are moved between its sections instead
			if (!canceled && source?.type === entryDragType && target && 'paneId' in target.data) {
				dropDashboardEntry(dashboard.id, source.data, target.data);
			}
		},
	});

	const { hosts, shown } = usePaneHosts(layout);
	// Pane headers pass swipes to `PhonePanes` through context, since the panes stay in one place in the tree to keep their state
	const [swipes] = useState(createSwipes);
	// A dashboard that opens in view shows its panes first, then fills in their widgets once that frame is painted. Parked and
	// prerendered dashboards build everything while hidden, and dashboards with a few widgets are quick enough to show at once.
	const [bodiesShown, setBodiesShown] = useState(
		() => parked || panes(layout).filter(({ widget }) => widget !== undefined).length <= instantWidgets,
	);
	useEffect(() => {
		if (bodiesShown) {
			return undefined;
		}
		let timeout: ReturnType<typeof setTimeout> | undefined;
		// A task queued from an animation frame runs after that frame is painted
		const frame = requestAnimationFrame(() => {
			timeout = setTimeout(() => startTransition(() => setBodiesShown(true)));
		});
		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(timeout);
		};
	}, [bodiesShown]);
	return (
		<div ref={container} {...stylex.props(styles.panes)} data-dashboard-panes data-zooming={zooming || undefined}>
			<DashboardLayoutContext value={layout}>
				<DashboardLockedContext value={locked}>
					<WidgetBodiesShownContext value={bodiesShown}>
						{nativeSplit ? (
							<NativePanes
								layout={layout}
								index={index}
								zoomedPaneId={zoomedPaneId}
								slide={slide}
								locked={locked}
								hosts={hosts}
							/>
						) : mobile ? (
							<PhonePanes
								dashboardId={dashboard.id}
								layout={layout}
								focusedPaneId={focusedPaneId}
								hosts={hosts}
								swipes={swipes}
								parked={parked}
							/>
						) : (
							<PaneNodeView
								dashboardId={dashboard.id}
								dashboardLayout={layout}
								zoomedPaneId={zoomedPaneId}
								hiddenBy={hiddenBy}
								zooming={zooming}
								minPaneSizes={minPaneSizes}
								hosts={hosts}
								node={layout}
							/>
						)}
						<PaneSwipeContext value={mobile ? swipes.emit : undefined}>
							{shown
								.filter((pane) => !nativeSplit || !isNativePane(pane))
								.map((pane) => (
									<PanePortal key={pane.id} hosts={hosts} paneId={pane.id}>
										{/* Panes hidden by the zoomed pane stop following the cursor and playing videos until they're shown */}
										<Activity mode={hiddenBy !== undefined && pane.id !== hiddenBy ? 'hidden' : 'visible'}>
											<PaneView
												dashboardId={dashboard.id}
												dashboardLayout={layout}
												focusedPaneId={focusedPaneId}
												zoomedPaneId={zoomedPaneId}
												zoomFillingPaneId={zoom?.paneId}
												pane={pane}
												nativePhone={nativePhone}
												// Closing the only pane does nothing unless there's a widget to remove
												closable={layout.kind === 'split' || pane.widget !== undefined}
											/>
										</Activity>
									</PanePortal>
								))}
						</PaneSwipeContext>
					</WidgetBodiesShownContext>
				</DashboardLockedContext>
			</DashboardLayoutContext>
		</div>
	);
}

type TabletPanelsProps = {
	layout: Dashboard['layout'];
	zoomedPaneId: string | undefined;
	/** Set while panes slide to their places because the zoomed pane changed */
	slide: NativeLook | undefined;
	locked: boolean;
	hosts: PaneHosts;
};

/** Where the native apps show panes, one at a time on phones when there's an `index` */
function NativePanes({ index, ...props }: TabletPanelsProps & { index: number | undefined }) {
	return (
		<div {...stylex.props(styles.native)}>
			{index === undefined ? (
				<TabletPanels {...props} />
			) : (
				<div {...stylex.props(styles.track)}>
					{panes(props.layout).map(({ id }, i) => (
						<div key={id} inert={i !== index} {...stylex.props(styles.page(i))}>
							<PaneSlot hosts={props.hosts} paneId={id} />
						</div>
					))}
				</div>
			)}
		</div>
	);
}

function TabletPanels({ layout, zoomedPaneId, slide, locked, hosts }: TabletPanelsProps) {
	const resized = useSelector(resizedLayout);
	// On the root, where the theme's colors resolve and `useThemeColor()` notices the change
	useLayoutEffect(() => {
		const { dataset } = document.documentElement;
		dataset['nativeSplit'] = '';
		return () => {
			delete dataset['nativeSplit'];
		};
	}, []);
	const unzoomed = paneRects(resized?.from === layout ? resized.layout : layout);
	const rects = zoomedPaneId === undefined ? unzoomed : zoomedPaneRects(unzoomed, zoomedPaneId);
	const byId = new Map(panes(layout).map((pane) => [pane.id, pane]));
	return (
		<div {...stylex.props(styles.native, styles.frame)}>
			{rects.map(({ paneId, x, y, width, height }) => (
				<div
					key={paneId}
					data-native-panel
					// Panes behind the zoomed one stay in the document, since 3D views can't be shown again after they leave it
					{...stylex.props(
						styles.panel(x, y, width, height),
						slide && styles.slidingPanel,
						!slide && zoomedPaneId !== undefined && paneId !== zoomedPaneId && styles.hiddenPanel,
					)}
				>
					{isNativePane(byId.get(paneId)!) ? (
						<div {...stylex.props(styles.nativePane)} />
					) : (
						<PaneSlot hosts={hosts} paneId={paneId} />
					)}
					{slide && <NativeStandIn pane={byId.get(paneId)!} look={slide} locked={locked} />}
				</div>
			))}
		</div>
	);
}
