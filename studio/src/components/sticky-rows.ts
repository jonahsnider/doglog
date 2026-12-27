// Pins the groups of a virtualized tree that are scrolled past to its top, so it's clear where the rows below are
// while scrolling through a long group. Rows are all `rowHeight` tall, in the tree's order.

import type { Virtualizer } from '@tanstack/react-virtual';

/** Keep a revealed row clear of its pinned ancestors and the fades. Virtual scrolling ignores CSS scroll padding. */
export function revealTreeRow(
	virtualizer: Virtualizer<HTMLDivElement, Element>,
	index: number,
	level: number,
	rowHeight: number,
) {
	const height = virtualizer.scrollRect?.height ?? 0;
	const pinned = Math.min(level - 1, Math.floor(height / rowHeight / 2)) * rowHeight;
	const fade = Math.max(0, Math.min(height * 0.12, 40, (height - pinned - rowHeight) / 2));
	const offset = virtualizer.scrollOffset ?? 0;
	const top = index * rowHeight;
	if (top < offset + pinned + fade) {
		virtualizer.scrollToOffset(top - pinned - fade);
	} else if (top + rowHeight > offset + height - fade) {
		virtualizer.scrollToOffset(top + rowHeight + fade - height);
	}
}

/** A shown row of a tree, at `level` 1 at the top */
type TreeRow = { readonly level: number };

/** Index of each row's parent row, -1 at the top level, and the index after each row's last descendant */
export type RowFamilies = { readonly parents: Int32Array; readonly ends: Int32Array };

export function rowFamilies(rows: readonly TreeRow[]): RowFamilies {
	const parents = new Int32Array(rows.length);
	const ends = new Int32Array(rows.length);
	const open: number[] = [];
	for (const [index, row] of rows.entries()) {
		while (open.length > 0 && rows[open.at(-1)!]!.level >= row.level) {
			ends[open.pop()!] = index;
		}
		parents[index] = open.at(-1) ?? -1;
		open.push(index);
	}
	for (const index of open) {
		ends[index] = rows.length;
	}
	return { parents, ends };
}

/**
 * Expanded groups scrolled past while their children are still in view, pinned to the top of the list with the deepest
 * last. Each is pushed up as its last child scrolls out from under it.
 */
export function stickyRows(
	rows: readonly TreeRow[],
	{ parents, ends }: RowFamilies,
	offset: number,
	max: number,
	rowHeight: number,
): { index: number; top: number }[] {
	const sticky: { index: number; top: number }[] = [];
	while (sticky.length < max) {
		const slot = sticky.length * rowHeight;
		const level = sticky.length + 1;
		// The group at this level holding the row under the slot
		let index = Math.floor((offset + slot) / rowHeight);
		while (index >= 0 && index < rows.length && rows[index]!.level > level) {
			index = parents[index]!;
		}
		if (
			index < 0 ||
			index >= rows.length ||
			rows[index]!.level !== level ||
			// Collapsed or not a group
			ends[index] === index + 1 ||
			// Not scrolled under the slot yet
			index * rowHeight >= offset + slot
		) {
			break;
		}
		sticky.push({ index, top: Math.min(slot, (ends[index]! - 1) * rowHeight - offset) });
	}
	return sticky;
}
