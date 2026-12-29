import {
	firstPane,
	type PaneNode,
	resetDivider,
	resizeSplit,
	type Split,
	type SplitDirection,
} from '@doglog/dashboards/panes/layout';
import { childSizes } from '@doglog/dashboards/panes/split-sizes';
import { dividerSize, minPaneSizeIn, snapDistance } from '@/panes/pane-size';

// Resizes a layout from its dividers' places instead of the elements in the page (see `divider-snap`), for the native
// apps, which draw their own handles over the renderer. Places are shares of the dashboard's width or height, matching
// `paneRects()`, where each pane includes half of the gap around it.

/** In pixels */
export type LayoutSize = { width: number; height: number };

export type LayoutDivider = {
	splitId: string;
	/** Of the child before it */
	index: number;
	direction: SplitDirection;
	/** Along its split's direction */
	position: number;
	/** Across its split's direction, where the divider's line starts and ends */
	start: number;
	end: number;
	/** How far it can move on its own before a pane beside it is too small */
	min: number;
	max: number;
	/** Its split's share of the dashboard along its direction */
	extent: number;
	/** The first pane on each side of it */
	before: string;
	after: string;
};

type Span = { start: number; size: number };

function extentAlong(size: LayoutSize, direction: SplitDirection): number {
	return Math.max(direction === 'row' ? size.width : size.height, 1);
}

/** The smallest share of the dashboard a node can take for each of its panes to be at least `paneSize` of it */
function minShare(node: PaneNode, direction: SplitDirection, paneSize: number): number {
	if (node.kind === 'pane') {
		return paneSize;
	}
	const sizes = node.direction === direction ? childSizes(node) : undefined;
	return Math.max(...node.children.map((child, index) => minShare(child, direction, paneSize) / (sizes?.[index] ?? 1)));
}

/** The dividers of a layout shown at `size` */
export function layoutDividers(layout: PaneNode, size: LayoutSize): LayoutDivider[] {
	const paneShare = (direction: SplitDirection) => {
		const extent = extentAlong(size, direction);
		// Every pane has half a gap on each side, including the ones at the dashboard's edges
		return (minPaneSizeIn(layout, direction, extent - dividerSize) + dividerSize) / extent;
	};
	const paneShares = { row: paneShare('row'), column: paneShare('column') };

	const visit = (node: PaneNode, along: Record<SplitDirection, Span>): LayoutDivider[] => {
		if (node.kind === 'pane') {
			return [];
		}
		const { direction } = node;
		const span = along[direction];
		const across = along[direction === 'row' ? 'column' : 'row'];
		let { start } = span;
		const slots = childSizes(node).map((share) => {
			const slot = { start, size: share * span.size };
			start += slot.size;
			return slot;
		});
		return node.children.flatMap((child, index) => {
			const slot = slots[index]!;
			const next = node.children[index + 1];
			const inside = visit(child, { ...along, [direction]: slot });
			if (!next) {
				return inside;
			}
			const position = slot.start + slot.size;
			const nextEnd = position + slots[index + 1]!.size;
			return [
				{
					splitId: node.id,
					index,
					direction,
					position,
					start: across.start,
					end: across.start + across.size,
					// A pane that's already smaller, ex. sized on a larger screen, stays that size until it grows
					min: Math.min(slot.start + minShare(child, direction, paneShares[direction]), position),
					max: Math.max(nextEnd - minShare(next, direction, paneShares[direction]), position),
					extent: span.size,
					before: firstPane(child).id,
					after: firstPane(next).id,
				},
				...inside,
			];
		});
	};
	return visit(layout, { row: { start: 0, size: 1 }, column: { start: 0, size: 1 } });
}

/** The dividers that look like one line with `divider` and move with it, like `linkedDividers()` */
function linkedWith(dividers: readonly LayoutDivider[], divider: LayoutDivider, size: LayoutSize): LayoutDivider[] {
	const pixel = 1 / extentAlong(size, divider.direction);
	const acrossPixel = 1 / extentAlong(size, divider.direction === 'row' ? 'column' : 'row');
	let candidates = dividers.filter(
		(other) =>
			other !== divider &&
			other.direction === divider.direction &&
			canMove(other, size) &&
			Math.abs(other.position - divider.position) < pixel,
	);
	const line = [divider];
	for (let found = true; found;) {
		const touching = candidates.filter((other) =>
			line.some((part) => other.start - part.end < acrossPixel && part.start - other.end < acrossPixel),
		);
		line.push(...touching);
		const linked = new Set(touching);
		candidates = candidates.filter((other) => !linked.has(other));
		found = touching.length > 0;
	}
	return line.slice(1);
}

function findSplit(node: PaneNode, id: string): Split | undefined {
	if (node.kind === 'pane') {
		return undefined;
	}
	return node.id === id
		? node
		: node.children.reduce<Split | undefined>((found, child) => found ?? findSplit(child, id), undefined);
}

/** Identifies a divider in a layout */
export type DividerRef = Pick<LayoutDivider, 'splitId' | 'index'>;

export function sameDivider(a: DividerRef, b: DividerRef): boolean {
	return a.splitId === b.splitId && a.index === b.index;
}

/** Whether a divider has at least a pixel to move in */
export function canMove(divider: LayoutDivider, size: LayoutSize): boolean {
	return (divider.max - divider.min) * extentAlong(size, divider.direction) >= 1;
}

/** Moves a divider to `position`, or back to an even split within `snap` pixels of it */
function place(layout: PaneNode, divider: LayoutDivider, position: number, snap: number, size: LayoutSize): PaneNode {
	const { splitId, index, direction, extent } = divider;
	const split = findSplit(layout, splitId);
	if (!split) {
		return layout;
	}
	const delta = (position - divider.position) / extent;
	const sizes = childSizes(split).map((share, child) =>
		child === index ? share + delta : child === index + 1 ? share - delta : share,
	);
	return resizeSplit(layout, splitId, sizes, snap / (extent * extentAlong(size, direction)));
}

export type MovedDividers = {
	layout: PaneNode;
	/** The divider, the ones that move with it, and the ones it's lined up with */
	highlighted: DividerRef[];
};

/**
 * Drags a divider to `position` along with the ones in line with it, as far as they can all go. It snaps in line with
 * other dividers, and to an even split once `dropped`. `undefined` when it's no longer in the layout.
 */
export function moveDivider(
	layout: PaneNode,
	ref: DividerRef,
	position: number,
	size: LayoutSize,
	dropped: boolean,
): MovedDividers | undefined {
	const dividers = layoutDividers(layout, size);
	const divider = dividers.find((other) => sameDivider(other, ref));
	if (!divider) {
		return undefined;
	}
	const links = linkedWith(dividers, divider, size);
	const line = [divider, ...links];
	const min = Math.max(...line.map((part) => part.min));
	const max = Math.min(...line.map((part) => part.max));

	const extent = extentAlong(size, divider.direction);
	const moving = line.flatMap(({ splitId }) => findSplit(layout, splitId) ?? []);
	// Dividers inside the splits that move would move away from it
	const targets = dividers.filter(
		(other) =>
			other.direction === divider.direction && moving.every((split) => findSplit(split, other.splitId) === undefined),
	);
	const distance = (other: LayoutDivider) => Math.abs(other.position - position);
	const target = targets
		.filter(
			(other) =>
				distance(other) * extent <= snapDistance && other.position >= min - 1e-6 && other.position <= max + 1e-6,
		)
		.toSorted((a, b) => distance(a) - distance(b))[0]?.position;
	const end = target ?? Math.min(Math.max(position, min), max);

	const dropSnap = target === undefined ? snapDistance : 0.5;
	let moved = place(layout, divider, end, dropped ? dropSnap : 0, size);
	const ended = layoutDividers(moved, size).find((other) => sameDivider(other, ref))?.position ?? end;
	for (const link of links) {
		// Within half a pixel of an even split is one
		moved = place(moved, link, ended, dropped ? 0.5 : 0, size);
	}
	const guides = target === undefined ? [] : targets.filter((other) => Math.abs(other.position - target) * extent < 1);
	return { layout: moved, highlighted: [...line, ...guides] };
}

/** Lets the panes beside a divider, and the ones in line with it, share their space evenly again */
export function evenDivider(layout: PaneNode, ref: DividerRef, size: LayoutSize): PaneNode {
	const dividers = layoutDividers(layout, size);
	const divider = dividers.find((other) => sameDivider(other, ref));
	return divider
		? [divider, ...linkedWith(dividers, divider, size)].reduce(
				(next, { splitId, index }) => resetDivider(next, splitId, index),
				layout,
			)
		: layout;
}

/** A split's children and the shares they were resized to */
export type SplitResize = { splitId: string; children: string[]; sizes: number[] };

/** What resizing turned `before` into `after`, to apply to another copy of the layout */
export function splitResizes(before: PaneNode, after: PaneNode): SplitResize[] {
	if (before.kind === 'pane' || after.kind === 'pane') {
		return [];
	}
	const sizes = childSizes(after);
	const previous = childSizes(before);
	const resized = sizes.some((size, index) => Math.abs(size - (previous[index] ?? 0)) > 1e-6);
	return [
		...(resized ? [{ splitId: after.id, children: after.children.map(({ id }) => id), sizes }] : []),
		...after.children.flatMap((child, index) => splitResizes(before.children[index] ?? child, child)),
	];
}

/** Applies resizes from another copy of the layout, `undefined` if its panes have changed since */
export function applyResizes(layout: PaneNode, resizes: readonly SplitResize[]): PaneNode | undefined {
	return resizes.reduce<PaneNode | undefined>((next, { splitId, children, sizes }) => {
		const split = next && findSplit(next, splitId);
		return split &&
			split.children.length === children.length &&
			split.children.every(({ id }, index) => id === children[index])
			? resizeSplit(next, splitId, sizes, 1e-6)
			: undefined;
	}, layout);
}
