import { animate } from 'motion/mini';
import { type RefObject, useLayoutEffect, useState } from 'react';
import { findPane, type PaneNode } from '@doglog/dashboards/panes/layout';
import { duration, easing, useMotionTransition } from '@/lib/motion';

// Panes slide away faster than they slide back in
const zoomInTransition = { duration: duration.fastMin, ease: easing.exit };
const zoomOutTransition = { duration: duration.fastMax, ease: easing.entrance };

/** A pane zooming in to fill the dashboard, or out as the others are restored */
export type Zoom = { paneId: string; zoomingIn: boolean };

/**
 * Zooming a pane slides the other panes off the dashboard, away from it, and restoring them slides them back. Panes move
 * by where they are rather than how they're split, so all the panes left of the zoomed pane move together.
 *
 * Returns the zoom while it plays. Meanwhile the panes are laid out as if nothing is zoomed, and `index.css` lets them
 * move outside their splits. The zoomed pane is placed over the dashboard beneath the others, and resizes between its
 * panel and the dashboard's edges.
 */
export function useZoomAnimation(
	container: RefObject<HTMLElement | null>,
	layout: PaneNode,
	zoomedPaneId: string | undefined,
): Zoom | undefined {
	const zoomIn = useMotionTransition(zoomInTransition);
	const zoomOut = useMotionTransition(zoomOutTransition);
	const [previous, setPrevious] = useState(zoomedPaneId);
	const [zoom, setZoom] = useState<Zoom>();
	if (previous !== zoomedPaneId) {
		setPrevious(zoomedPaneId);
		const paneId = zoomedPaneId ?? previous;
		// A closed zoomed pane has nothing to slide back beside
		setZoom(
			zoomIn.duration === 0 || paneId === undefined || !findPane(layout, paneId)
				? undefined
				: { paneId, zoomingIn: zoomedPaneId !== undefined },
		);
	}

	useLayoutEffect(() => {
		const element = container.current;
		const zoomed = zoom && element?.querySelector<HTMLElement>(`[data-pane-id="${CSS.escape(zoom.paneId)}"]`);
		// The zoomed pane already fills the dashboard when zooming in, but its panel is still where it was
		const slot = zoomed?.closest('[data-panel]');
		if (!element || !zoom || !zoomed || !slot) {
			return undefined;
		}

		const panes = [...element.querySelectorAll<HTMLElement>('[data-pane-id]')].filter((pane) => pane !== zoomed);
		const wrapper = zoomed.parentElement!;
		const animations: ReturnType<typeof animate>[] = [];
		let stopped = false;
		// Measured once the splits that changed with the zoom are laid out. Splits size new panels in their own layout
		// effects, which React renders again after this one but before the frame is painted.
		queueMicrotask(() => {
			if (stopped) {
				return;
			}
			animations.push(
				...animatePanes(element, slot, wrapper, panes, zoom.zoomingIn, zoom.zoomingIn ? zoomIn : zoomOut),
			);
			void Promise.all(animations).then(() => {
				if (!stopped) {
					setZoom(undefined);
				}
				return undefined;
			});
		});

		return () => {
			stopped = true;
			for (const animation of animations) {
				animation.cancel();
			}
			// Panes that slid away are hidden by now, and stay in the layout if the zoomed pane closes without sliding them back
			for (const pane of panes) {
				pane.style.removeProperty('transform');
			}
			wrapper.style.removeProperty('inset');
		};
	}, [container, zoom, zoomIn, zoomOut]);

	return zoom;
}

/** Slides `panes` away from the zoomed pane's panel, `slot`, or back, as its `wrapper` grows from the panel to the dashboard or shrinks back */
function animatePanes(
	element: HTMLElement,
	slot: Element,
	wrapper: HTMLElement,
	panes: HTMLElement[],
	zoomingIn: boolean,
	transition: ReturnType<typeof useMotionTransition>,
): ReturnType<typeof animate>[] {
	const bounds = element.getBoundingClientRect();
	const target = slot.getBoundingClientRect();
	const offsets = panes.map((pane) => {
		const rect = pane.getBoundingClientRect();
		// Panes beside the zoomed pane move as far as its edge is from the dashboard's, within a pixel of rounding
		const x =
			rect.right <= target.left + 1
				? bounds.left - target.left
				: rect.left >= target.right - 1
					? bounds.right - target.right
					: 0;
		const y =
			rect.bottom <= target.top + 1
				? bounds.top - target.top
				: rect.top >= target.bottom - 1
					? bounds.bottom - target.bottom
					: 0;
		return `translate(${x}px, ${y}px)`;
	});

	// The zoomed pane grows from its panel to the dashboard's edges, or shrinks back, with the same timing as the panes
	// beside it, so they stay next to it. Its widget is laid out again at each size.
	const inPanel = [
		target.top - bounds.top,
		bounds.right - target.right,
		bounds.bottom - target.bottom,
		target.left - bounds.left,
	]
		.map((edge) => `${edge}px`)
		.join(' ');
	return [
		animate(wrapper, { inset: zoomingIn ? [inPanel, '0px'] : ['0px', inPanel] }, transition),
		...panes.map((pane, index) => {
			const away = offsets[index] ?? 'none';
			return animate(pane, { transform: zoomingIn ? ['none', away] : [away, 'none'] }, transition);
		}),
	];
}
