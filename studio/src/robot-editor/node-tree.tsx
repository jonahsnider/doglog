// The Robot editor's tree of the model's nodes, which selects them like clicking them in the 3D view does
import { TextInput } from '@astryxdesign/core/TextInput';
import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { useVirtualizer } from '@tanstack/react-virtual'; // oxlint-disable studio/no-manual-memo -- React Compiler skips this component because of `useVirtualizer()`
import { Tree, TreeItem, type TreeItemData, TreeItemIndicator, TreeItemLabel } from '@ui-sdk/react/tree';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Claims, EditorModel } from '@/robot-editor/editor-model';
import { hoverAtom, selectionAtom } from '@/robot-editor/editor-state';

const rowHeight = 28;

const styles = stylex.create({
	tree: { display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 },
	search: { flexShrink: 0, paddingInline: spacingVars['--spacing-2'], paddingBottom: spacingVars['--spacing-2'] },
	scroller: { flex: 1, minHeight: 0, overflowY: 'auto', paddingBottom: spacingVars['--spacing-2'] },
	rows: { position: 'relative' },
	row: {
		position: 'absolute',
		insetInline: spacingVars['--spacing-2'],
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		borderRadius: radiusVars['--radius-element'],
		paddingInlineEnd: spacingVars['--spacing-2'],
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		cursor: 'default',
		outlineOffset: '-2px',
	},
	hovered: { backgroundColor: colorVars['--color-overlay-hover'] },
	selected: { backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 20%, transparent)` },
	label: { display: 'flex', flex: 1, alignItems: 'center', gap: spacingVars['--spacing-1'], minWidth: 0 },
	name: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
	// Nodes inside a part's, which move with it
	inherited: { color: colorVars['--color-text-secondary'] },
	part: {
		flexShrink: 0,
		paddingInline: spacingVars['--spacing-1'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 15%, transparent)`,
		color: colorVars['--color-accent'],
		fontSize: typeScaleVars['--text-supporting-size'],
	},
	indicator: {
		display: 'flex',
		flexShrink: 0,
		color: colorVars['--color-icon-secondary'],
		transform: { default: null, ':is([data-expanded])': 'rotate(90deg)' },
		transitionProperty: 'transform',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	leaf: { flexShrink: 0, width: 16 },
	chevron: { width: 16, height: 16 },
});

function treeItems(
	model: EditorModel,
	nodes: readonly number[],
	shown: ReadonlySet<number> | undefined,
): TreeItemData[] {
	return nodes
		.filter((node) => shown === undefined || shown.has(node))
		.map((node) => {
			const { name, children } = model.nodes[node]!;
			return {
				value: String(node),
				label: name,
				children: children.length > 0 ? treeItems(model, children, shown) : undefined,
			};
		});
}

function ancestorsOf(model: EditorModel, node: number): number[] {
	const ancestors: number[] = [];
	for (let parent = model.nodes[node]!.parent; parent !== undefined; parent = model.nodes[parent]!.parent) {
		ancestors.push(parent);
	}
	return ancestors;
}

/** The nodes whose names have `query` in them and the nodes above them, `undefined` without a query */
function searchResults(model: EditorModel, query: string): Set<number> | undefined {
	const search = query.trim().toLowerCase();
	if (search === '') {
		return undefined;
	}
	const shown = new Set<number>();
	for (const [index, { name }] of model.nodes.entries()) {
		if (name.toLowerCase().includes(search)) {
			shown.add(index);
			for (const ancestor of ancestorsOf(model, index)) {
				shown.add(ancestor);
			}
		}
	}
	return shown;
}

/** The rows shown, in order, with their level from 0 */
function visibleRows(items: readonly TreeItemData[], expanded: ReadonlySet<string>, level = 0) {
	const rows: { item: TreeItemData; level: number }[] = [];
	for (const item of items) {
		rows.push({ item, level });
		if (item.children && expanded.has(item.value)) {
			rows.push(...visibleRows(item.children, expanded, level + 1));
		}
	}
	return rows;
}

export function NodeTree({
	model,
	claims,
	partNames,
}: {
	model: EditorModel;
	claims: Claims;
	partNames: readonly string[];
}) {
	const [query, setQuery] = useState('');
	const shown = useMemo(() => searchResults(model, query), [model, query]);
	const items = useMemo(() => treeItems(model, model.roots, shown), [model, shown]);
	// Every top-level node starts expanded, since a CAD export's root is usually the robot's one assembly
	const [toggled, setToggled] = useState<ReadonlySet<string>>(() => new Set(model.roots.map(String)));
	const expanded = shown === undefined ? toggled : new Set([...shown].map(String));
	const { nodes: selection } = useSelector(selectionAtom);
	const hover = useSelector(hoverAtom);
	const selected = new Set(selection);

	// Nodes selected in the 3D view are shown, with the nodes above them expanded
	const [shownSelection, setShownSelection] = useState(selection);
	if (shownSelection !== selection) {
		setShownSelection(selection);
		const ancestors = selection.flatMap((node) => ancestorsOf(model, node)).map(String);
		if (ancestors.some((value) => !toggled.has(value))) {
			setToggled(new Set([...toggled, ...ancestors]));
		}
	}

	const rows = visibleRows(items, expanded);
	const container = useRef<HTMLDivElement>(null);
	// react-doctor-disable-next-line react-hooks-js/incompatible-library -- React Compiler skips this component rather than memoizing the mutable virtualizer
	const virtualizer = useVirtualizer({
		count: rows.length,
		getScrollElement: () => container.current,
		estimateSize: () => rowHeight,
		overscan: 10,
		useFlushSync: false,
	});
	const firstSelected = rows.findIndex(({ item }) => selected.has(Number(item.value)));
	useEffect(() => {
		if (firstSelected !== -1) {
			virtualizer.scrollToIndex(firstSelected, { align: 'auto' });
		}
	}, [virtualizer, firstSelected, shownSelection]);

	const select = (node: number, event: Event | undefined) => {
		const adding =
			(event instanceof MouseEvent || event instanceof KeyboardEvent) &&
			(event.metaKey || event.ctrlKey || event.shiftKey);
		const nodes = adding
			? selected.has(node)
				? selection.filter((other) => other !== node)
				: [...selection, node]
			: [node];
		selectionAtom.set({ nodes, part: undefined });
	};

	return (
		<div {...stylex.props(styles.tree)}>
			<div {...stylex.props(styles.search)}>
				<TextInput
					type="search"
					label="Search nodes"
					isLabelHidden
					startIcon="search"
					placeholder="Search nodes"
					size="sm"
					width="100%"
					value={query}
					onChange={setQuery}
				/>
			</div>
			<div ref={container} {...stylex.props(styles.scroller)}>
				<Tree
					aria-label="Model nodes"
					mode="none"
					items={items}
					expanded={[...expanded]}
					expandOnPress={false}
					onExpandedChange={(next) => {
						if (shown === undefined) {
							setToggled(new Set(next));
						}
					}}
					onAction={(value, { event }) => select(Number(value), event)}
					{...stylex.props(styles.rows)}
					style={{ height: virtualizer.getTotalSize() }}
				>
					{virtualizer.getVirtualItems().map(({ index, start }) => {
						const { item, level } = rows[index]!;
						const node = Number(item.value);
						const owner = claims.owner[node]!;
						const claimer = claims.claimer[node]!;
						return (
							<TreeItem
								key={item.value}
								value={item.value}
								{...stylex.props(styles.row, hover === node && styles.hovered, selected.has(node) && styles.selected)}
								style={{ top: start, height: rowHeight, paddingInlineStart: 4 + level * 12 }}
								onPointerEnter={() => hoverAtom.set(node)}
								onPointerLeave={() => hoverAtom.set(undefined)}
							>
								<TreeItemLabel {...stylex.props(styles.label)}>
									{item.children ? (
										<TreeItemIndicator {...stylex.props(styles.indicator)}>
											<ChevronRightIcon {...stylex.props(styles.chevron)} />
										</TreeItemIndicator>
									) : (
										<span {...stylex.props(styles.leaf)} />
									)}
									<span
										title={owner !== -1 && claimer === -1 ? `Moves with ${partNames[owner]}` : undefined}
										{...stylex.props(styles.name, owner !== -1 && claimer === -1 && styles.inherited)}
									>
										{item.label}
									</span>
								</TreeItemLabel>
								{claimer !== -1 && <span {...stylex.props(styles.part)}>{partNames[claimer]}</span>}
							</TreeItem>
						);
					})}
				</Tree>
			</div>
		</div>
	);
}
