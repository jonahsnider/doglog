// A row of the Robot editor's node tree, drawn like a row of Astryx's tree list, with its guide lines
import { Icon } from '@astryxdesign/core/Icon';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import {
	colorVars,
	durationVars,
	easeVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import * as stylex from '@stylexjs/stylex';
import { TreeItem, type TreeItemData, TreeItemIndicator, TreeItemLabel } from '@ui-sdk/react/tree';
import { useState } from 'react';
import { hoverAtom } from '@/robot-editor/editor-state';

/** A row's box, 28px with compact padding, and the 2px gap between rows */
export const rowHeight = 30;
/** Each level's indent */
const indent = 16;
/** Where a level's guide line is from a row's start, centered under the chevron: 8px padding + 16px / 2 */
const guideStart = 16;

const hoverImage = `linear-gradient(${colorVars['--color-overlay-hover']}, ${colorVars['--color-overlay-hover']})`;

const styles = stylex.create({
	item: {
		position: 'absolute',
		insetInline: spacingVars['--spacing-2'],
		display: 'flex',
		paddingBlock: `calc(${spacingVars['--spacing-0-5']} / 2)`,
		cursor: 'default',
		// Its row draws its focus ring, inside the gap between rows
		outline: 'none',
	},
	row: {
		display: 'flex',
		flex: 1,
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		minWidth: 0,
		paddingBlock: spacingVars['--spacing-1'],
		paddingInlineEnd: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		fontSize: typeScaleVars['--text-body-size'],
		lineHeight: typeScaleVars['--text-body-leading'],
		color: colorVars['--color-text-primary'],
		transitionProperty: 'background-image',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
		// The focused item's ring, see `publishFocusVisibleVars`
		outline: 'var(--_focus-outline, none)',
		outlineOffset: 'var(--_focus-outline-offset, 0)',
	},
	hovered: { backgroundImage: hoverImage },
	selected: { backgroundColor: colorVars['--color-accent-muted'] },
	guide: {
		position: 'absolute',
		top: 0,
		width: 1,
		borderRadius: 1,
		backgroundColor: colorVars['--color-border-emphasized'],
		zIndex: 1,
		pointerEvents: 'none',
	},
	// Continues to the next sibling below, over the gap between rows
	guideFull: { height: 'calc(100% + 1px)' },
	// The last in its group ends at its row's bottom
	guideLast: { height: `calc(100% - ${spacingVars['--spacing-0-5']} / 2)` },
	label: { display: 'flex', flex: 1, alignItems: 'center', gap: spacingVars['--spacing-2'], minWidth: 0 },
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
		lineHeight: typeScaleVars['--text-supporting-leading'],
	},
	indicator: {
		display: 'flex',
		flexShrink: 0,
		width: spacingVars['--spacing-4'],
		height: spacingVars['--spacing-4'],
		color: colorVars['--color-icon-secondary'],
		transform: { default: null, ':is([data-expanded])': 'rotate(90deg)' },
		transitionProperty: 'transform',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	// Keep the glyph aligned with the tree's fixed indent when text scales.
	chevron: {
		width: spacingVars['--spacing-4'],
		height: spacingVars['--spacing-4'],
		fontSize: spacingVars['--spacing-4'],
	},
	// A pinned row's slot, see `StickyNodeRow`, hiding the rows scrolled under it
	stickySlot: {
		position: 'absolute',
		insetInline: 0,
		overflow: 'hidden',
		backgroundColor: colorVars['--color-background-card'],
	},
	sticky: {
		borderWidth: 0,
		padding: 0,
		backgroundColor: 'transparent',
		color: 'inherit',
		fontFamily: 'inherit',
		textAlign: 'start',
		cursor: 'pointer',
	},
});

export type Row = {
	readonly item: TreeItemData;
	/** 1 at the top level */
	readonly level: number;
	/** Whether each node from the top level down to this row's is the last shown in its group, one more than its level */
	readonly lasts: readonly boolean[];
};

/**
 * The line from a row up to its parent, and the lines beside it of the groups above it that continue below it. The
 * line at level `column` is of the row's ancestor, or the row, one level down.
 */
function Guides({ lasts }: { lasts: readonly boolean[] }) {
	const level = lasts.length - 1;
	return lasts.slice(1).map((last, column) => {
		const own = column === level - 1;
		return (
			(own || !last) && (
				<span
					// oxlint-disable-next-line react/no-array-index-key -- A row's guides are by level
					key={column}
					{...stylex.props(styles.guide, own && last ? styles.guideLast : styles.guideFull)}
					style={{ left: guideStart + column * indent }}
				/>
			)
		);
	});
}

type RowLabels = {
	/** The part claiming the node */
	part: string | undefined;
	/** The part whose node it's inside, which it moves with */
	movesWith: string | undefined;
	/** The part excluding the node, which it'd move with otherwise */
	excludedFrom: string | undefined;
};

/** The node's name, with a tooltip of the whole name when it's cut off and the part it moves with */
function NodeName({
	label,
	movesWith,
	excludedFrom,
}: { label: string } & Pick<RowLabels, 'movesWith' | 'excludedFrom'>) {
	const [truncated, setTruncated] = useState(false);
	const tooltip = [
		truncated ? label : undefined,
		excludedFrom === undefined ? undefined : `Excluded from ${excludedFrom}`,
		movesWith === undefined ? undefined : `Moves with ${movesWith}`,
	]
		.filter((line) => line !== undefined)
		.join('\n');
	return (
		<Tooltip content={tooltip} isEnabled={tooltip !== ''} hasHoverIndication={false}>
			<span
				{...stylex.props(styles.name, movesWith !== undefined && styles.inherited)}
				onPointerEnter={(event) => setTruncated(event.currentTarget.scrollWidth > event.currentTarget.clientWidth)}
			>
				{label}
			</span>
		</Tooltip>
	);
}

function rowPadding(level: number) {
	return { paddingInlineStart: 8 + (level - 1) * indent };
}

export function NodeRow({
	row: { item, lasts, level },
	top,
	hovered,
	selected,
	part,
	movesWith,
	excludedFrom,
}: {
	row: Row;
	top: number;
	hovered: boolean;
	selected: boolean;
} & RowLabels) {
	return (
		<TreeItem
			value={item.value}
			data-node={item.value}
			{...focusOutlineProps.publishFocusVisibleVars(styles.item)}
			style={{ top, height: rowHeight }}
			onPointerEnter={() => hoverAtom.set(Number(item.value))}
			onPointerLeave={() => hoverAtom.set(undefined)}
		>
			<Guides lasts={lasts} />
			<div
				{...stylex.props(styles.row, hovered && styles.hovered, selected && styles.selected)}
				style={rowPadding(level)}
			>
				<TreeItemLabel {...stylex.props(styles.label)}>
					{/* Leaves leave out the chevron's space, so they're indented like their siblings' chevrons */}
					{item.children && (
						<TreeItemIndicator {...stylex.props(styles.indicator)}>
							<Icon icon="chevronRight" size="sm" color="inherit" xstyle={styles.chevron} />
						</TreeItemIndicator>
					)}
					<NodeName label={item.label} movesWith={movesWith} excludedFrom={excludedFrom} />
				</TreeItemLabel>
				{part !== undefined && <span {...stylex.props(styles.part)}>{part}</span>}
			</div>
		</TreeItem>
	);
}

/**
 * An expanded node pinned to the top of the tree while its nodes are scrolled under it, see `stickyRows()`. It's drawn
 * outside the tree, which already names it to screen readers, and clicking it scrolls back to it.
 */
export function StickyNodeRow({
	row: { item, lasts, level },
	slot,
	top,
	hovered,
	selected,
	part,
	movesWith,
	excludedFrom,
	onClick,
}: {
	row: Row;
	/** Where the row is pinned when it isn't being pushed out */
	slot: number;
	top: number;
	hovered: boolean;
	selected: boolean;
	onClick: () => void;
} & RowLabels) {
	return (
		// Clipped to its slot, so a row being pushed out slides under the one above it
		<div {...stylex.props(styles.stickySlot)} style={{ top: slot, height: rowHeight }}>
			<button
				type="button"
				tabIndex={-1}
				data-node={item.value}
				{...stylex.props(styles.item, styles.sticky)}
				style={{ top: top - slot, height: rowHeight }}
				onClick={onClick}
				onPointerEnter={() => hoverAtom.set(Number(item.value))}
				onPointerLeave={() => hoverAtom.set(undefined)}
			>
				<Guides lasts={lasts} />
				<span
					{...stylex.props(styles.row, hovered && styles.hovered, selected && styles.selected)}
					style={rowPadding(level)}
				>
					<span {...stylex.props(styles.label)}>
						<span data-expanded="" {...stylex.props(styles.indicator)}>
							<Icon icon="chevronRight" size="sm" color="inherit" xstyle={styles.chevron} />
						</span>
						<NodeName label={item.label} movesWith={movesWith} excludedFrom={excludedFrom} />
					</span>
					{part !== undefined && <span {...stylex.props(styles.part)}>{part}</span>}
				</span>
			</button>
		</div>
	);
}
