// The Robot editor's tree of the model's nodes, which selects them like clicking them in the 3D view does. It's drawn
// like Astryx's tree list, see `NodeRow`, virtualized for models with thousands of nodes.
import { TextInput } from '@astryxdesign/core/TextInput';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { useVirtualizer } from '@tanstack/react-virtual'; // oxlint-disable studio/no-manual-memo -- React Compiler skips this component because of `useVirtualizer()`
import { Tree, type TreeItemData } from '@ui-sdk/react/tree';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Matrix4 } from 'three';
import { AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import type { Claims, EditorModel } from '@/robot-editor/editor-model';
import { hoverAtom, selectionAtom } from '@/robot-editor/editor-state';
import { NodeRow, type Row, rowHeight } from '@/robot-editor/node-tree-row';
import {
	centerModelOn,
	claimProblem,
	isCenteredOn,
	isSizeOf,
	makePart,
	setDimensionsFrom,
} from '@/robot-editor/node-actions';
import { newPartName } from '@/robot-editor/part-edits';
import { namedParts, type RobotJson } from '@/three/project-schema';

const styles = stylex.create({
	// As tall as its rows, up to the panel it's in
	tree: { display: 'flex', flexDirection: 'column', minHeight: 0 },
	search: { flexShrink: 0, paddingInline: spacingVars['--spacing-2'], paddingBottom: spacingVars['--spacing-2'] },
	scroller: { flexShrink: 1, minHeight: 0, overflowY: 'auto', paddingBottom: spacingVars['--spacing-2'] },
	// Keeps the guides drawn over the rows inside the tree
	rows: { position: 'relative', isolation: 'isolate' },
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

/** The rows shown, in order */
function visibleRows(
	items: readonly TreeItemData[],
	expanded: ReadonlySet<string>,
	above: readonly boolean[] = [],
): Row[] {
	const rows: Row[] = [];
	for (const [index, item] of items.entries()) {
		const lasts = [...above, index === items.length - 1];
		rows.push({ item, lasts });
		if (item.children && expanded.has(item.value)) {
			rows.push(...visibleRows(item.children, expanded, lasts));
		}
	}
	return rows;
}

/** What can be done with nodes from their menu, the right-clicked one or the selection it's in */
function nodeMenu(
	model: EditorModel,
	claims: Claims,
	robot: RobotJson,
	mount: Matrix4,
	nodes: readonly number[],
): MenuEntry[] {
	const select = () => selectionAtom.set({ nodes, part: undefined });
	const problem = claimProblem(model, claims, robot, nodes);
	const claimer = nodes.length === 1 ? claims.claimer[nodes[0]!]! : -1;
	const part = claimer === -1 ? undefined : namedParts(robot.parts)[claimer]!.name;
	const them = nodes.length === 1 ? 'it' : 'them';
	return [
		part === undefined
			? {
					label: 'Make part',
					disabled: problem !== undefined,
					description: problem,
					onSelect: () => makePart(model, claims, robot, nodes, mount, newPartName(robot)),
				}
			: { label: `Select ${part}`, onSelect: () => selectionAtom.set({ nodes: claims.claimed[claimer]!, part }) },
		'separator',
		{
			label: `Center the model on ${them}`,
			disabled: isCenteredOn(model, nodes, mount),
			onSelect: () => {
				select();
				centerModelOn(model, nodes);
			},
		},
		{
			label: "Use as the robot's dimensions",
			disabled: isSizeOf(model, robot, nodes, mount),
			onSelect: () => {
				select();
				setDimensionsFrom(model, nodes, mount);
			},
		},
		...(nodes.length === 1
			? [
					'separator' as const,
					{ label: 'Copy name', onSelect: () => void navigator.clipboard.writeText(model.nodes[nodes[0]!]!.name) },
				]
			: []),
	];
}

export function NodeTree({
	model,
	claims,
	robot,
	mount,
}: {
	model: EditorModel;
	claims: Claims;
	robot: RobotJson;
	mount: Matrix4;
}) {
	const partNames = namedParts(robot.parts).map(({ name }) => name);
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
				<AppContextMenu
					label="Node actions"
					items={(target) => {
						const value = target.closest<HTMLElement>('[data-node]')?.dataset['node'];
						if (value === undefined) {
							return [{ label: 'Collapse all', onSelect: () => setToggled(new Set()) }];
						}
						const node = Number(value);
						return nodeMenu(model, claims, robot, mount, selected.has(node) ? selection : [node]);
					}}
				>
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
							const { item } = rows[index]!;
							const node = Number(item.value);
							const owner = claims.owner[node]!;
							const claimer = claims.claimer[node]!;
							return (
								<NodeRow
									key={item.value}
									row={rows[index]!}
									top={start}
									hovered={hover === node}
									selected={selected.has(node)}
									part={claimer === -1 ? undefined : partNames[claimer]}
									movesWith={owner !== -1 && claimer === -1 ? partNames[owner] : undefined}
								/>
							);
						})}
					</Tree>
				</AppContextMenu>
			</div>
		</div>
	);
}
