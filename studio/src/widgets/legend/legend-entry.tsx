import { colorVars, spacingVars, typographyVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { type ReactNode, useState } from 'react';
import { MarqueeText } from '@/components/marquee-text';
import { useBindingDrag } from '@/entries/drag';
import { FittedEntryName } from '@/entries/fitted-entry-name';
import { isRobotBinding } from '@/widgets/field/robots';
import { rowHeight } from '@/widgets/legend/connections';
import { FollowPicker } from '@/widgets/legend/follow-picker';
import type { LegendItem } from '@/widgets/legend/legend';
import { legendEntryMarker } from './markers.stylex';
import { RemoveEntry } from './remove-entry';
import { RolePicker } from '@/widgets/legend/role-picker';
import { LegendSwatch } from '@/widgets/legend/swatch';
import { SourceTags } from '@/widgets/line-sample';

const styles = stylex.create({
	entry: {
		display: 'flex',
		minWidth: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-1-5'],
	},
	nested: { paddingInlineStart: spacingVars['--spacing-4'] },
	// Shrinks first, but only down to its shortest form, or half the row for long ones, see `FittedEntryName`
	name: (shortest: number) => ({
		minWidth: `min(${shortest}px, 50%)`,
		paddingBlock: spacingVars['--spacing-0-5'],
		fontFamily: typographyVars['--font-family-code'],
	}),
	// Role labels have their own width limit. Let the name yield the remaining space to the controls.
	withRole: { minWidth: 0 },
	secondary: { color: colorVars['--color-text-secondary'] },
	spacer: { flex: 1 },
	// Room for another row's follow button
	followSpace: { flexShrink: 0, width: spacingVars['--spacing-5'] },
	// Shrinks once the name is as short as it gets, scrolling to show the rest while hovered like it
	note: { flexShrink: 0.001, color: colorVars['--color-text-secondary'] },
	error: { color: colorVars['--color-text-error'] },
});

function entryStyles({ nested = false }: LegendItem) {
	return stylex.props(legendEntryMarker, styles.entry, nested && styles.nested);
}

// Keep pickers clear and use the tighter editing spacing next to units and notes.
function removeLayout(item: LegendItem, vertical: boolean, showRole: boolean) {
	if (vertical || showRole) {
		return 'inline';
	}
	return item.note !== undefined || item.error !== undefined ? 'compact' : 'overlay';
}

/** Robots in 3D show the robot they're drawn as instead of their role */
function roleShown({ binding, robot }: LegendItem, roles: boolean) {
	if (robot !== undefined && isRobotBinding(binding)) {
		return 'robot';
	}
	return roles && (binding.roleLabel !== undefined || binding.ghost !== undefined) ? 'role' : undefined;
}

export function LegendEntry({
	item,
	vertical,
	dropRole,
	roles,
	distinctFrom,
	followable,
	handle,
}: {
	item: LegendItem;
	vertical: boolean;
	dropRole: string | undefined;
	roles: boolean;
	distinctFrom: readonly string[];
	/** Some item can be followed, so the others leave room for its button to keep the pickers in a column */
	followable: boolean;
	/** Dragged to connect the binding to another */
	handle: ReactNode;
}) {
	const { binding } = item;
	const shownRole = roleShown(item, roles);
	const showRole = shownRole === 'role';
	const { ref, handleRef, handleProps, handleStyle, registration } = useBindingDrag(binding, {
		orientation: vertical ? 'vertical' : 'horizontal',
		dropRole,
	});
	return (
		<>
			<li
				ref={ref}
				{...entryStyles(item)}
				// Rows are the same height, so connections can be drawn between them
				style={vertical ? { height: rowHeight } : undefined}
				// Right-clicking the item offers to remove its binding, middle-clicking removes it
				data-binding-id={binding.id}
				data-robot-model={item.robot}
			>
				<LegendSwatch item={item} />
				<LegendName
					name={binding.name}
					distinctFrom={distinctFrom}
					handleRef={handleRef}
					handleProps={handleProps}
					xstyle={[handleStyle, showRole && styles.withRole, (binding.hidden || item.dimmed) && styles.secondary]}
				/>
				{vertical && <span {...stylex.props(styles.spacer)} />}
				{shownRole !== undefined && <RolePicker binding={binding} robot={item.robot} />}
				{item.follow === undefined ? (
					followable && <span {...stylex.props(styles.followSpace)} />
				) : (
					<FollowPicker binding={binding} follow={item.follow} />
				)}
				<SourceTags item={item} />
				{item.note !== undefined && <MarqueeText xstyle={styles.note}>{item.note}</MarqueeText>}
				{item.controls}
				{item.error !== undefined && <span {...stylex.props(styles.error)}>{item.error}</span>}
				<RemoveEntry binding={binding} layout={removeLayout(item, vertical, showRole)} />
				{handle}
			</li>
			{registration}
		</>
	);
}

/** The entry's name, fitted to the row, and dragged to reorder it */
function LegendName({
	name,
	distinctFrom,
	handleRef,
	handleProps,
	xstyle,
}: {
	name: string;
	distinctFrom: readonly string[];
	handleRef: (element: Element | null) => void;
	handleProps: ReturnType<typeof useBindingDrag>['handleProps'];
	xstyle: stylex.StyleXStyles;
}) {
	const [shortest, setShortest] = useState(0);
	return (
		// Dragged by the name to reorder it, so its handle can be dragged to connect it
		<span ref={handleRef} {...handleProps} {...stylex.props(styles.name(shortest), xstyle)}>
			<FittedEntryName name={name} distinctFrom={distinctFrom} onShortestWidth={setShortest} />
		</span>
	);
}
