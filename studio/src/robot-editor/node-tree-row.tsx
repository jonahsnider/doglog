// A row of the Robot editor's node tree, drawn like a row of Astryx's tree list, with its guide lines
import { Icon } from '@astryxdesign/core/Icon';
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
		width: 16,
		height: 16,
		color: colorVars['--color-icon-secondary'],
		transform: { default: null, ':is([data-expanded])': 'rotate(90deg)' },
		transitionProperty: 'transform',
		transitionDuration: durationVars['--duration-fast'],
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	chevron: { width: 16, height: 16, fontSize: 16 },
	leaf: { flexShrink: 0, width: 16 },
});

export type Row = {
	readonly item: TreeItemData;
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

export function NodeRow({
	row: { item, lasts },
	top,
	hovered,
	selected,
	part,
	movesWith,
}: {
	row: Row;
	top: number;
	hovered: boolean;
	selected: boolean;
	/** The part claiming the node */
	part: string | undefined;
	/** The part whose node it's inside, which it moves with */
	movesWith: string | undefined;
}) {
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
				style={{ paddingInlineStart: 8 + (lasts.length - 1) * indent }}
			>
				<TreeItemLabel {...stylex.props(styles.label)}>
					{item.children ? (
						<TreeItemIndicator {...stylex.props(styles.indicator)}>
							<Icon icon="chevronRight" size="sm" color="inherit" xstyle={styles.chevron} />
						</TreeItemIndicator>
					) : (
						<span {...stylex.props(styles.leaf)} />
					)}
					<span
						title={movesWith === undefined ? undefined : `Moves with ${movesWith}`}
						{...stylex.props(styles.name, movesWith !== undefined && styles.inherited)}
					>
						{item.label}
					</span>
				</TreeItemLabel>
				{part !== undefined && <span {...stylex.props(styles.part)}>{part}</span>}
			</div>
		</TreeItem>
	);
}
