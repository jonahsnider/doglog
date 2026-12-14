import { IconButton } from '@astryxdesign/core/IconButton';
import {
	colorVars,
	fontWeightVars,
	textSizeVars,
	durationVars,
	easeVars,
	spacingVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import ChevronRightIcon from 'lucide-react/icons/chevron-right';
import { useBindingDrag } from '@/entries/drag';
import { EntryName } from '@/entries/entry-name';
import { EntryTypeMark } from '@/entries/value-marks';
import { NoData } from '@/widgets/no-data';
import type { Column } from '@/widgets/table/columns';

const styles = stylex.create({
	headerCell: {
		display: 'flex',
		minWidth: 0,
		flexDirection: 'column',
		// Headers spanning several header rows line up with the fields' headers at the bottom
		justifyContent: 'flex-end',
		containerType: 'inline-size',
		paddingInline: spacingVars['--spacing-2'],
		borderInlineStartWidth: 1,
		borderInlineStartStyle: 'solid',
		borderInlineStartColor: colorVars['--color-border'],
	},
	// Expanded columns are split into their fields' columns below them
	parentCell: {
		borderBottomWidth: 1,
		borderBottomStyle: 'solid',
		borderBottomColor: colorVars['--color-border'],
	},
	placement: (column: string, row: string) => ({ gridColumn: column, gridRow: row }),
	name: {
		display: 'flex',
		minWidth: 0,
		height: 32,
		fontSize: { default: '0.8125rem', '@container (width < 9.25rem)': textSizeVars['--font-size-sm'] },
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
		whiteSpace: 'nowrap',
	},
	label: {
		minWidth: 0,
		overflow: 'hidden',
		textOverflow: 'ellipsis',
		fontWeight: fontWeightVars['--font-weight-medium'],
	},
	grab: { cursor: 'grab' },
	note: {
		flexShrink: 0,
		fontSize: textSizeVars['--font-size-sm'],
		color: colorVars['--color-text-secondary'],
	},
	unit: { marginInlineStart: 'auto' },
	source: { maxWidth: '40%', overflow: 'hidden', textOverflow: 'ellipsis' },
	sourcedIcon: { display: { default: 'flex', '@container (width < 9.25rem)': 'none' } },
	expandButton: { flexShrink: 0, margin: `calc(-1 * ${spacingVars['--spacing-1']})` },
	chevron: {
		transitionProperty: 'rotate',
		transitionDuration: `calc(${durationVars['--duration-fast']} * var(--motion-scale))`,
		transitionTimingFunction: easeVars['--ease-standard'],
	},
	chevronExpanded: { rotate: '90deg' },
});

/** A column's header, which spans the columns of its fields while it's expanded */
export function ColumnHeader({
	column,
	headerRows,
	expanded,
	onToggle,
}: {
	column: Column;
	headerRows: number;
	expanded: boolean;
	onToggle: () => void;
}) {
	// Fields' columns are part of their entry's column, only the entry's own column can be dragged or dropped on
	const own = column.depth === 0 && !column.extra;
	const { ref, handleRef, handleProps, registration } = useBindingDrag(column.binding, {
		orientation: 'horizontal',
		disabled: !own,
	});
	const isParent = column.children.length > 0;
	return (
		<>
			<div
				ref={own ? ref : undefined}
				// Right-clicking the column offers to remove its binding, middle-clicking removes it
				data-binding-id={column.binding.id}
				{...stylex.props(
					styles.headerCell,
					isParent && styles.parentCell,
					styles.placement(
						`${column.start + 2} / span ${column.span}`,
						isParent ? String(column.depth + 1) : `${column.depth + 1} / ${headerRows + 1}`,
					),
				)}
			>
				<div {...stylex.props(styles.name)}>
					{column.expandable && (
						<IconButton
							label={`${expanded ? 'Collapse' : 'Expand'} ${column.label}`}
							icon={<ChevronRightIcon {...stylex.props(styles.chevron, expanded && styles.chevronExpanded)} />}
							variant="ghost"
							size="sm"
							aria-expanded={expanded}
							xstyle={styles.expandButton}
							onClick={onToggle}
						/>
					)}
					{column.type !== undefined && (
						<span {...stylex.props(column.source !== undefined && styles.sourcedIcon)}>
							<EntryTypeMark type={column.type} />
						</span>
					)}
					{column.depth === 0 ? (
						// Only the name starts a drag, not the expand button
						<span
							ref={own ? handleRef : undefined}
							{...handleProps}
							{...stylex.props(styles.label, own && styles.grab)}
						>
							<EntryName name={column.label} />
						</span>
					) : (
						<span {...stylex.props(styles.label)}>{column.label}</span>
					)}
					<HeaderDetails column={column} />
				</div>
			</div>
			{registration}
		</>
	);
}

function HeaderDetails({ column }: { column: Column }) {
	return (
		<>
			{column.source !== undefined && <span {...stylex.props(styles.note, styles.source)}>{column.source}</span>}
			{column.depth === 0 && column.type === undefined && <NoData />}
			{column.format?.label !== undefined && (
				<span {...stylex.props(styles.note, styles.unit)}>{column.format.label}</span>
			)}
		</>
	);
}
