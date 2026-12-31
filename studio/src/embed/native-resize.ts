import { hashKey } from '@tanstack/react-query';
import { balanceLayout, type PaneNode } from '@doglog/dashboards/panes/layout';
import { getDashboard, updateDashboard } from '@/dashboards/dashboards';
import { zoomPane } from '@/dashboards/pane-state';
import { finishSaves } from '@/embed/native-saves';
import { resizedLayout } from '@/lib/mobile-layout';
import {
	canMove,
	type DividerRef,
	evenDivider,
	layoutDividers,
	type LayoutSize,
	moveDivider,
	sameDivider,
	splitResizes,
} from '@/panes/layout-dividers';
import { movePanes } from '@/panes/native-zoom';
import { paneRects } from '@/panes/pane-highlights';

function viewerLayout(): PaneNode | undefined {
	return getDashboard('viewer')?.layout;
}

/** Where the native apps put their handles, and their own content over panes */
function places(layout: PaneNode, size: LayoutSize, highlighted: readonly DividerRef[] = []) {
	return {
		rects: paneRects(layout),
		dividers: layoutDividers(layout, size)
			.filter((divider) => canMove(divider, size))
			.map(({ splitId, index, direction, position, start, end, before, after }) => ({
				splitId,
				index,
				direction,
				position,
				start,
				end,
				before,
				after,
				highlighted: highlighted.some((other) => sameDivider(other, { splitId, index })),
			})),
	};
}

/** Shows a resized layout and returns the resizes for the native app to save to the original dashboard */
function finish(before: PaneNode, after: PaneNode, size: LayoutSize) {
	updateDashboard('viewer', (dashboard) => ({ ...dashboard, layout: after }));
	resizedLayout.set(undefined);
	return { ...places(after, size), resizes: splitResizes(before, after) };
}

/** The native apps draw divider handles in Resize mode. The layout they resize and its limits stay here. */
export const resizeControls = {
	paneDividers(width: number, height: number) {
		const layout = viewerLayout();
		return layout ? places(layout, { width, height }) : null;
	},
	/** Returns null when the divider is gone, ex. someone else closed a pane beside it */
	dragDivider(splitId: string, index: number, position: number, width: number, height: number) {
		const size = { width, height };
		const from = viewerLayout();
		const moved = from && moveDivider(from, { splitId, index }, position, size, false);
		if (!moved) {
			resizedLayout.set(undefined);
			return null;
		}
		resizedLayout.set({ from, layout: moved.layout });
		return places(moved.layout, size, moved.highlighted);
	},
	dropDivider(splitId: string, index: number, position: number, width: number, height: number) {
		const size = { width, height };
		const from = viewerLayout();
		const moved = from && moveDivider(from, { splitId, index }, position, size, true);
		if (!moved) {
			resizedLayout.set(undefined);
			return null;
		}
		return finish(from, moved.layout, size);
	},
	resetDivider(splitId: string, index: number, width: number, height: number) {
		const size = { width, height };
		const from = viewerLayout();
		return from ? finish(from, evenDivider(from, { splitId, index }, size), size) : null;
	},
	cancelResize() {
		resizedLayout.set(undefined);
	},
	/**
	 * Applies the zoom and a saved layout that only differs in its pane sizes, ex. after an undo, without loading the widgets again.
	 * Returns whether it could.
	 */
	syncPanes(layout: PaneNode, zoomed: string | null) {
		const current = viewerLayout();
		if (!current || hashKey([balanceLayout(current)]) !== hashKey([balanceLayout(layout)])) {
			return false;
		}
		if (hashKey([current]) !== hashKey([layout])) {
			updateDashboard('viewer', (dashboard) => ({ ...dashboard, layout }));
		}
		finishSaves();
		zoomPane('viewer', zoomed ?? undefined);
		return true;
	},
};

/** Applies a zoom or layout like `resizeControls.syncPanes()`, and returns once its panes are in place */
export function syncPanes(layout: PaneNode, zoomed: string | null) {
	return movePanes(() => resizeControls.syncPanes(layout, zoomed));
}
