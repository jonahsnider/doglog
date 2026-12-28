import { useNavigate } from '@tanstack/react-router';
import { colorVars, focusVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import { focusOutlineProps } from '@astryxdesign/core/utils/focusOutline.stylex';
import * as stylex from '@stylexjs/stylex';
import { useDraggable, useDroppable } from '@dnd-kit/react';
import { TreeItem, TreeItemLabel } from '@ui-sdk/react/tree';
import { memo, use, useRef, useState } from 'react';
import { AppActionMenu, AppContextMenu, type MenuEntry } from '@/components/app-context-menu';
import { SectionHeaderLabel } from '@/entries/section-header-label';
import { GroupCheckbox, GroupMark, type RowCheck, TypeMark } from '@/entries/value-marks';
import { EntryRowValue } from '@/entries/entry-value';
import { deviceMenuItems, entryMenuItems, tuneFolderItems } from '@/entries/entry-menu';
import { addDashboardWidget } from '@/dashboards/add-widget';
import { DashboardIdContext } from '@/dashboards/panes';
import type { EntryDragData, EntryDragItem, EntrySectionDropData } from '@/entries/drag';
import { entryDragType, entryRowDragType, entryRowSensors } from '@/entries/drag';
import { sectionMenuItems } from '@/entries/sections';
import type { EntryTreeNode, EntryTreeRow } from '@/entries/tree';
import { ContainsBoundMark, IndentGuides, PartialSourcesMark, RowIndicator, RowLabel } from '@/entries/entry-row-parts';
import { revealEntry } from './editing';
import { entryRowMarker } from './markers.stylex';
import { defaultWidget } from '@/widgets/registry';
import './entry-row.css';

// Use Astryx's visual tokens. Fixed-height, gapless rows keep virtual scroll offsets simple.
// Tighter indents and type icons in place of empty chevron slots leave room for names and values.
export const rowHeight = 28;

const styles = stylex.create({
	// The fill extends past the search field's edge; the first icon starts at that edge.
	row: {
		position: 'absolute',
		insetInline: spacingVars['--spacing-1'],
		display: 'flex',
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-element'],
		paddingInlineEnd: spacingVars['--spacing-1'],
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		// Keep the ring inside the row so the scroller doesn't clip it at the top.
		outlineOffset: { default: null, ':focus-visible': `calc(-1 * ${focusVars['--focus-outline-width']})` },
		backgroundColor: {
			default: null,
			':hover': colorVars['--color-overlay-hover'],
			':focus-visible': colorVars['--color-overlay-hover'],
		},
	},
	revealed: { backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 22%, transparent)` },
	// Square while dropping on its section, so the section's rows highlight as one block
	dropTarget: {
		borderRadius: 0,
		backgroundColor: {
			default: `color-mix(in srgb, ${colorVars['--color-accent']} 8%, transparent)`,
			':hover': colorVars['--color-overlay-hover'],
			':focus-visible': colorVars['--color-overlay-hover'],
		},
	},
	entry: {
		cursor: { default: 'grab', ':active': 'grabbing' },
	},
	sticky: {
		outline: 'none',
		cursor: 'pointer',
		textAlign: 'start',
	},
	stickySlot: {
		position: 'absolute',
		insetInline: 0,
		overflow: 'hidden',
	},
	label: {
		display: 'flex',
		flex: 1,
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		height: '100%',
		minWidth: 0,
	},
	// Share cramped rows with the preview without letting it take all the space
	entryLabel: {
		minWidth: 'min(7.5rem, 65%)',
		overflow: 'hidden',
	},
});

// Memoized so rows don't re-render when the cursor moves, only their values do
export const EntryRowView = memo(function EntryRowView({
	row,
	top,
	highlights,
	dropTarget,
	editing,
	containsBound,
	check,
	group,
	activeGuide,
	focused,
	revealed,
}: {
	row: EntryTreeRow;
	top: number;
	highlights: readonly number[] | undefined;
	dropTarget: boolean;
	/** Entries have checkboxes that bind them to the edited widget, instead of being added to the dashboard by double-clicking */
	editing: boolean;
	/** The edited widget shows entries in this group, marked like a folder with changes in a code editor */
	containsBound: boolean;
	check: RowCheck | undefined;
	group: readonly EntryDragItem[] | undefined;
	/** Level of the group whose guide is emphasized, when the row is in it */
	activeGuide: number | undefined;
	/** The row focused last, which holds the tree's tab stop */
	focused: boolean;
	revealed: boolean;
}) {
	const navigate = useNavigate();
	const dashboardId = use(DashboardIdContext);
	const { item: node, level, section } = row;
	const { entry, field } = node;
	const contextOnly = node.hiddenRole === 'ancestor';
	const fixed = node.section !== undefined || contextOnly;
	const dragId = contextOnly ? `hidden:${node.value}` : node.value;
	const unsupported = entry?.kind === 'unsupported';
	// Rows showing a struct's only field are added as the value they show
	const shown = field ?? entry;
	const widget = shown && defaultWidget(shown);
	const add = widget && (() => addDashboardWidget(dashboardId, widget));
	const { ref: dragRef } = useDraggable<EntryDragData>({
		id: dragId,
		type: unsupported ? entryRowDragType : entryDragType,
		disabled: fixed,
		sensors: entryRowSensors,
		data: { name: node.value, field: field?.name, group, section },
	});
	const { ref: dropRef } = useDroppable<EntrySectionDropData>({
		id: dragId,
		accept: (source) => source.data['section'] !== undefined,
		// The Active section lists entries again, they can't be moved to it
		disabled: section === 'active',
		data: { section },
	});
	const rowElement = useRef<HTMLElement>(null);
	// Every visible row mounts at once when a log opens, and the action menu is most of a row, so it waits until the
	// row is hovered or focused. Without hover, its button shows right away, so it's there from the start.
	const [menuReady, setMenuReady] = useState(() => matchMedia('(hover: none)').matches);
	const ref = (element: Element | null) => {
		dragRef(element);
		dropRef(element);
		rowElement.current = element instanceof HTMLElement ? element : null;
	};
	const style = rowStyle(top, level);

	if (fixed) {
		return (
			// Without the drag ref, headers don't get dnd-kit's drag handle attributes
			<TreeItem
				value={node.value}
				data-value={node.value}
				ref={dropRef}
				{...focusOutlineProps.focusVisible(styles.row, dropTarget && styles.dropTarget)}
				style={style}
			>
				<IndentGuides level={level} active={activeGuide} />
				<TreeItemLabel {...stylex.props(styles.label)}>
					<RowIndicator expandable={node.children !== undefined} />
					<EntryRowLabel node={node} highlights={highlights} check={check} containsBound={containsBound} />
				</TreeItemLabel>
			</TreeItem>
		);
	}

	const fill = revealed ? styles.revealed : dropTarget && styles.dropTarget;
	const menuItems = (): MenuEntry[] => [
		...tuneFolderItems(dashboardId, node.value, group),
		...deviceMenuItems(node.value, navigate),
		...(section === 'active' ? [{ label: 'Show in entry browser', onSelect: () => revealEntry(node.value) }] : []),
		...entryMenuItems(dashboardId, entry, field, add),
		...sectionMenuItems(node.value, section),
	];
	return (
		<AppContextMenu items={menuItems} label="Entry actions">
			<TreeItem
				value={node.value}
				// The tree keeps bindings independent and doesn't calculate a mixed state for them.
				render={check === 'partial' ? (props) => <div {...props} aria-checked="mixed" /> : undefined}
				// Tells the tree which row has focus, see `EntryRows`
				data-value={node.value}
				data-entry-row=""
				ref={ref}
				{...focusOutlineProps.focusVisible(entryRowMarker, styles.row, fill, styles.entry)}
				style={style}
				onDoubleClick={editing ? undefined : add}
				onPointerEnter={() => setMenuReady(true)}
				onFocus={() => setMenuReady(true)}
			>
				<IndentGuides level={level} active={activeGuide} />
				<TreeItemLabel {...stylex.props(styles.label, styles.entryLabel)}>
					<RowIndicator expandable={node.children !== undefined} />
					<EntryRowLabel node={node} highlights={highlights} check={check} containsBound={containsBound} />
				</TreeItemLabel>
				<PartialSourcesMark node={node} />
				{node.children && <GroupMark path={node.value} />}
				{entry && <EntryRowValue entry={entry} field={field} hasChildren={node.children !== undefined} />}
				<div data-entry-actions="">
					<AppActionMenu
						items={menuItems}
						label="Entry actions"
						accessibleLabel={`Actions for ${node.value}`}
						// Only the focused row's button is a tab stop, so Tab doesn't stop at every row's
						isFocusable={focused}
						finalFocus={rowElement}
						deferred={!menuReady}
					/>
				</div>
			</TreeItem>
		</AppContextMenu>
	);
});

/**
 * Ancestors of the rows at the top of the list, pinned there while their children scroll under them. They have no
 * background, shadow, or fade, since the frame behind them can be translucent; the rows under them are hidden instead.
 */
export function StickyRow({
	row,
	slot,
	top,
	highlights,
	containsBound,
	check,
	activeGuide,
	onClick,
}: {
	row: EntryTreeRow;
	/** Where the row is pinned when it isn't being pushed out */
	slot: number;
	top: number;
	highlights: readonly number[] | undefined;
	containsBound: boolean;
	check: RowCheck | undefined;
	activeGuide: number | undefined;
	onClick: () => void;
}) {
	const { item: node, level } = row;
	return (
		// Clipped to its slot, so a row being pushed out slides under the one above it without a background to hide it
		<div {...stylex.props(styles.stickySlot)} style={{ top: slot, height: rowHeight }}>
			<button
				type="button"
				tabIndex={-1}
				{...stylex.props(styles.row, styles.sticky)}
				style={rowStyle(top - slot, level)}
				onClick={onClick}
			>
				<IndentGuides level={level} active={activeGuide} />
				<RowIndicator sticky />
				<EntryRowLabel node={node} highlights={highlights} check={check} containsBound={containsBound} sticky />
			</button>
		</div>
	);
}

function EntryRowLabel({
	node,
	highlights,
	check,
	containsBound,
	sticky,
}: {
	node: EntryTreeNode;
	highlights: readonly number[] | undefined;
	check: RowCheck | undefined;
	containsBound: boolean;
	sticky?: boolean;
}) {
	if (node.section === 'pinned') {
		return <SectionHeaderLabel section="pinned" count={node.children?.length ?? 0} />;
	}
	const { entry } = node;
	return (
		<>
			{entry ? <TypeMark entry={entry} check={check} /> : <GroupCheckbox check={check} sticky={sticky} />}
			<RowLabel
				node={node}
				highlights={highlights}
				unsupported={entry?.kind === 'unsupported' && !entry.video}
				bound={entry !== undefined && check === 'checked'}
			/>
			{containsBound && <ContainsBoundMark />}
		</>
	);
}

function rowStyle(top: number, level: number) {
	return { top, height: rowHeight, paddingInlineStart: `calc(${spacingVars['--spacing-1']} + ${(level - 1) * 12}px)` };
}
