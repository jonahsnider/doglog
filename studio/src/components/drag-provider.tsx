import { iconStyles } from './icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import {
	colorVars,
	fontWeightVars,
	radiusVars,
	shadowVars,
	spacingVars,
	typeScaleVars,
	typographyVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { type DropAnimationFunction, Feedback } from '@dnd-kit/dom';
import * as stylex from '@stylexjs/stylex';
import { DragDropProvider, DragOverlay, KeyboardSensor } from '@dnd-kit/react';
import LayoutDashboardIcon from 'lucide-react/icons/layout-dashboard';
import { cubicBezier } from 'motion/react';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { EntryName } from '@/entries/entry-name';
import { duration, easing, reducesMotion } from '@/lib/motion';
import { combineDashboards, moveDashboardPane, movePaneToNewDashboard } from '@/dashboards/panes';
import { isDashboardDrag, isFolderDrag, isSplitZone } from '@/dashboards/drag';
import { moveDashboards, moveFolder } from '@/dashboards/sharing';
import { entryPointerSensor, isEntryDrag, isEntryRowDrag } from '@/entries/drag';
import { isNewDashboardDrop, isPaneDrag, isPaneDrop, nearestSide, type PaneDragData } from '@/panes/drag';
import { getWidgetType } from '@/widgets/registry';
import { dropSource, isSourceDrag } from '@/sidebar/move-source';
import { recordDropLanding } from '@/sidebar/drag';

const styles = stylex.create({
	preview: {
		width: 'max-content',
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-border'],
		backgroundColor: colorVars['--color-background-popover'],
		color: colorVars['--color-text-primary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		lineHeight: '1rem',
	},
	entry: {
		maxWidth: '20rem',
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		whiteSpace: 'nowrap',
		borderRadius: radiusVars['--radius-element'],
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-2'],
		fontFamily: typographyVars['--font-family-code'],
		boxShadow: shadowVars['--shadow-med'],
	},
	pane: {
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-element'],
		paddingBlock: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-3'],
		fontWeight: fontWeightVars['--font-weight-medium'],
		boxShadow: shadowVars['--shadow-high'],
	},
});

/** Sensors of entries, dashboards and panes use their own */
const sensors = [entryPointerSensor, KeyboardSensor];

/**
 * Lets dashboards, panes, and entries be dragged anywhere in the app:
 * dashboards and folders to move them in the sidebar, dashboards onto the open dashboard's split zones, panes beside
 * other panes or onto the sidebar,
 * sources to reorder them or move them to other windows,
 * entries onto widgets (handled by `DashboardPanes`), and entry browser rows between its sections (handled by `EntryBrowser`).
 */
export function DragProvider({ children }: { children: ReactNode }) {
	const router = useRouter();
	return (
		<DragDropProvider
			sensors={sensors}
			onDragStart={({ operation }, manager) => {
				// Undoes skipping the drop animation below. Previews never animate back, their source may be gone by then,
				// ex. an entry moved to another axis's legend, and they'd fly to the corner of the window.
				const feedback = manager.registry.plugins.get(Feedback);
				if (feedback) {
					feedback.dropAnimation = hasPreview(operation.source) ? null : followDropSpot;
				}
			}}
			onDragEnd={({ operation, canceled, nativeEvent }, manager) => {
				const { source, target } = operation;
				if (canceled || !source) {
					return;
				}

				const drop = target?.data;
				if (isPaneDrag(source)) {
					const { dashboardId, paneId } = source.data;
					if (isPaneDrop(drop) && target?.element) {
						const side = nearestSide(target.element.getBoundingClientRect(), operation.position.current);
						moveDashboardPane(dashboardId, paneId, drop.paneId, side);
					} else if (isNewDashboardDrop(drop) && drop.target) {
						movePaneToNewDashboard(dashboardId, paneId, drop.target);
					}
				} else if (isDashboardDrag(source) || isFolderDrag(source)) {
					if (isDashboardDrag(source) && isSplitZone(drop)) {
						combineDashboards(drop.dashboardId, source.data.dashboardId, drop.side);
					} else if (isNewDashboardDrop(drop) && drop.target) {
						// Rows moved in their own section stay the same row, see `settleDrop()`. Others show up as a new one.
						if (isDashboardDrag(source)) {
							recordDropLanding(source.data.dashboardId, source.element, target?.element);
							if (source.data.shared === drop.shared) {
								settleDrop(source.element);
							}
							moveDashboards(router, source.data.ids, drop.shared, drop.target);
						} else {
							if (source.data.scope === drop.target.scope) {
								settleDrop(source.element);
							}
							moveFolder(router, source.data.folderId, source.data.scope, drop.target);
						}
						// It moves in from where it was dropped, see `dropLanding()`, instead of flying back to its old spot
						const feedback = manager.registry.plugins.get(Feedback);
						if (feedback) {
							feedback.dropAnimation = null;
						}
					}
				} else if (isSourceDrag(source) && dropSource(source, nativeEvent)) {
					// It moves to another window, instead of flying back to its row
					const feedback = manager.registry.plugins.get(Feedback);
					if (feedback) {
						feedback.dropAnimation = null;
					}
				}
			}}
		>
			{children}
			{/* Entry browser rows are virtualized and can unmount mid-drag, and panes are too big to drag around, so a preview follows the pointer instead. Dashboards move in the sidebar. */}
			<DragOverlay dropAnimation={null} disabled={(source) => !hasPreview(source)}>
				{(source) =>
					isPaneDrag(source) ? (
						<PanePreview data={source.data} />
					) : (
						(isEntryDrag(source) || isEntryRowDrag(source)) && (
							<div {...stylex.props(styles.preview, styles.entry)}>
								<EntryName name={source.data.name} />
							</div>
						)
					)
				}
			</DragOverlay>
		</DragDropProvider>
	);
}

const dropEase = cubicBezier(...easing.move);

/**
 * Moves what was dropped into its spot. Unlike dnd-kit's own drop animation, which measures the spot once, it keeps its
 * offset from the spot as it closes, so it moves along when the spot does, ex. up as the sidebar's Shared heading closes.
 */
const followDropSpot: DropAnimationFunction = async ({ element, feedbackElement, placeholder, translate, moved }) => {
	const spot = placeholder ?? element;
	if (!moved || !(feedbackElement instanceof HTMLElement) || reducesMotion()) {
		return;
	}

	const start = feedbackElement.getBoundingClientRect();
	const from = spot.getBoundingClientRect();
	await new Promise<void>((resolve) => {
		let startTime: number | undefined;
		const frame = (time: number) => {
			startTime ??= time;
			// As long as the Shared heading takes to open or close, so it doesn't land and then move with its spot
			const progress = dropEase(Math.min((time - startTime) / (duration.mediumMin * 1000), 1));
			const to = spot.getBoundingClientRect();
			const x = translate.x + to.left - start.left + (start.left - from.left) * (1 - progress);
			const y = translate.y + to.top - start.top + (start.top - from.top) * (1 - progress);
			// dnd-kit positions it with this until it puts it back in its spot
			feedbackElement.style.setProperty('--dnd-translate', `${x}px ${y}px 0`);
			if (progress < 1) {
				requestAnimationFrame(frame);
			} else {
				resolve();
			}
		};
		requestAnimationFrame(frame);
	});
};

/**
 * Puts a row dropped in its own section back in the sidebar right away. dnd-kit only lets go of it after the drop's
 * next render, but the sidebar moves it to its new spot before then, which closes the popover dnd-kit shows it in. It
 * would be hidden, with nothing in its spot, so the rows below would jump up for a moment.
 */
function settleDrop(element: Element | undefined): void {
	if (element instanceof HTMLElement) {
		element.removeAttribute('popover');
		delete element.dataset['dndDragging'];
	}
}

/** Whether a preview follows the pointer while dragging `source`, instead of the source itself moving */
function hasPreview(source: Parameters<typeof isPaneDrag>[0]): boolean {
	return isEntryDrag(source) || isEntryRowDrag(source) || isPaneDrag(source);
}

function PanePreview({ data }: { data: PaneDragData }) {
	const type = data.widgetType === undefined ? undefined : getWidgetType(data.widgetType);
	const PaneIcon = type?.icon ?? LayoutDashboardIcon;
	return (
		<div {...stylex.props(styles.preview, styles.pane)}>
			<Icon icon={PaneIcon} size="sm" xstyle={iconStyles.inline} />
			{type?.name ?? 'Empty pane'}
		</div>
	);
}
