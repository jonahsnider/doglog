import { expect, test } from 'vite-plus/test';
import { createPane, type PaneNode, resizeSplit, type Split } from '@doglog/dashboards/panes/layout';
import { childSizes } from '@doglog/dashboards/panes/split-sizes';
import { applyResizes, evenDivider, layoutDividers, moveDivider, splitResizes } from './layout-dividers';

const size = { width: 1000, height: 800 };

function split(id: string, direction: Split['direction'], children: PaneNode[]): Split {
	return { kind: 'split', id, direction, children };
}

function pane(id: string): PaneNode {
	return { ...createPane(), id };
}

function sizesOf(layout: PaneNode | undefined, id: string): number[] {
	const find = (node: PaneNode): Split | undefined =>
		node.kind === 'pane'
			? undefined
			: node.id === id
				? node
				: node.children.reduce<Split | undefined>((found, child) => found ?? find(child), undefined);
	return childSizes(find(layout!)!).map((share) => Math.round(share * 1000) / 1000);
}

/** Two rows, each with two panes side by side */
const rows = split('rows', 'column', [
	split('top', 'row', [pane('a'), pane('b')]),
	split('bottom', 'row', [pane('c'), pane('d')]),
]);

test('dividers in line move together, up to a quarter of the dashboard, in one set of resizes', () => {
	const top = { splitId: 'top', index: 0 };
	const moved = moveDivider(rows, top, 0.6, size, true)!;
	expect([sizesOf(moved.layout, 'top'), sizesOf(moved.layout, 'bottom')]).toEqual([
		[0.6, 0.4],
		[0.6, 0.4],
	]);
	expect(splitResizes(rows, moved.layout).map(({ splitId }) => splitId)).toEqual(['top', 'bottom']);
	expect(sizesOf(moveDivider(rows, top, 0.95, size, true)!.layout, 'bottom')).toEqual([0.75, 0.25]);
	expect(evenDivider(moved.layout, top, size)).toEqual(rows);
});

test('a divider snaps in line with another, and to an even split only once dropped', () => {
	const uneven = resizeSplit(rows, 'bottom', [0.7, 0.3]);
	const top = { splitId: 'top', index: 0 };
	const lined = moveDivider(uneven, top, 0.695, size, false)!;
	expect(sizesOf(lined.layout, 'top')).toEqual([0.7, 0.3]);
	expect(lined.highlighted).toMatchObject([top, { splitId: 'bottom', index: 0 }]);

	const wide = resizeSplit(uneven, 'top', [0.6, 0.4]);
	expect(sizesOf(moveDivider(wide, top, 0.505, size, false)!.layout, 'top')).toEqual([0.505, 0.495]);
	expect(moveDivider(wide, top, 0.505, size, true)!.layout).toEqual(uneven);
});

test('a nested split keeps its proportions and limits how far the divider beside it moves', () => {
	const nested = split('outer', 'row', [
		pane('a'),
		split('stack', 'column', [pane('b'), split('inner', 'row', [pane('c'), pane('d')])]),
	]);
	const uneven = resizeSplit(resizeSplit(nested, 'outer', [0.25, 0.75]), 'inner', [0.6, 0.4]);
	// The 40% pane reaches a quarter of the dashboard first
	const moved = moveDivider(uneven, { splitId: 'outer', index: 0 }, 0.7, size, true)!.layout;
	expect(sizesOf(moved, 'outer')).toEqual([0.375, 0.625]);
	expect(sizesOf(moved, 'inner')).toEqual([0.6, 0.4]);
});

test('panes stop at 200 pixels, and one that is already smaller only grows', () => {
	const layout = split('row', 'row', [pane('a'), pane('b')]);
	const narrow = { width: 600, height: 500 };
	const [divider] = layoutDividers(layout, narrow);
	// Half of the gaps on both sides of the pane count towards its share
	expect(divider!.min * 600).toBeCloseTo(206);
	const small = resizeSplit(layout, 'row', [0.2, 0.8]);
	expect(layoutDividers(small, narrow)[0]!.min).toBeCloseTo(0.2);
	expect(sizesOf(moveDivider(small, { splitId: 'row', index: 0 }, 0.1, narrow, true)!.layout, 'row')).toEqual([
		0.2, 0.8,
	]);
});

test('resizes apply to a copy whose widgets changed, but not one whose panes changed', () => {
	const resizes = splitResizes(rows, moveDivider(rows, { splitId: 'top', index: 0 }, 0.6, size, true)!.layout);
	expect(sizesOf(applyResizes(rows, resizes), 'bottom')).toEqual([0.6, 0.4]);
	const replaced = { ...rows, children: [rows.children[0]!, split('bottom', 'row', [pane('c'), pane('e')])] };
	expect(applyResizes(replaced, resizes)).toBeUndefined();
});
