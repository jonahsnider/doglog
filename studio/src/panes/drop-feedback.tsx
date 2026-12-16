import { EntryName } from '@/entries/entry-name';
import { getFieldEntryParts } from '@/widgets/source-entries';
import {
	colorVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import type { Draggable, Droppable } from '@dnd-kit/dom';
import { useDragOperation } from '@dnd-kit/react';
import * as stylex from '@stylexjs/stylex';
import type { PartEntry } from '@doglog/dashboards/three/robot-parts';
import { use } from 'react';
import { DashboardLayoutContext } from '@/dashboards/panes';
import { findPane } from '@doglog/dashboards/panes/layout';
import { getVisibleEntry } from '@/data/data-store';
import { droppedWidget } from '@/dashboards/entry-drop';
import { formatEntryType } from '@/data/samples';
import {
	droppedEntryName,
	droppedGroupNames,
	type EntryDragData,
	type EntryDropData,
	isEntryDrag,
} from '@/entries/drag';
import {
	boundEntryCount,
	entryLimit,
	unboundEntryNames,
	widgetEntryLimitMessage,
} from '@doglog/dashboards/widgets/bindings';
import { getWidgetType } from '@/widgets/registry';
import type { WidgetBinding, WidgetType } from '@/widgets/widget-type';
import { acceptsDrop } from '@doglog/dashboards/widgets/widget-definition';

type ReorderPosition = { left: number; top: number; width: number; height: number };

const styles = stylex.create({
	feedback: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: spacingVars['--spacing-1'],
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'center',
		padding: spacingVars['--spacing-4'],
		borderRadius: radiusVars['--radius-element'],
		borderWidth: 2,
		borderStyle: 'dashed',
		textAlign: 'center',
		fontSize: typeScaleVars['--text-label-size'],
		lineHeight: typeScaleVars['--text-label-leading'],
		fontWeight: fontWeightVars['--font-weight-medium'],
		backdropFilter: 'blur(4px)',
	},
	accepted: {
		borderColor: colorVars['--color-accent'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 8%, transparent)`,
		color: colorVars['--color-text-primary'],
	},
	rejected: {
		borderColor: colorVars['--color-error'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-error']} 8%, transparent)`,
		color: colorVars['--color-text-error'],
	},
	reorder: {
		pointerEvents: 'none',
		position: 'fixed',
		zIndex: 10,
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: colorVars['--color-accent'],
	},
	reorderAt: (left: number, top: number, width: number, height: number) => ({
		left: `${left}px`,
		top: `${top}px`,
		width: `${width}px`,
		height: `${height}px`,
	}),
});

const noBindings: readonly WidgetBinding[] = [];

/**
 * Shows where a dragged entry will go: a message over the widget about dropping it, or a line where it's reordered to.
 * Without a widget, the message says which widget the pane will show.
 */
export function DropFeedback({
	paneId,
	type,
	bindings = noBindings,
}: {
	paneId: string;
	type?: WidgetType | undefined;
	bindings?: readonly WidgetBinding[];
}) {
	const { source, target } = useDragOperation<
		EntryDragData | EntryDropData,
		Draggable<EntryDragData>,
		Droppable<EntryDropData>
	>();
	const drop = target?.data;
	// Panes dragged over the widget show their own feedback
	const dragged = drop?.paneId === paneId && isEntryDrag(source) ? source.data : undefined;
	if (!dragged) {
		return undefined;
	}

	if (drop?.index !== undefined) {
		const from = bindings.findIndex((binding) => binding.id === dragged.bindingId);
		return <ReorderIndicator from={from} drop={drop} element={target?.element} />;
	}
	// Parts of a widget that set the dropped entry's role, ex. a graph's right axis, highlight themselves
	if (drop?.role !== undefined) {
		return undefined;
	}

	const parts =
		type?.id === 'field' ? getFieldEntryParts(type, findPane(use(DashboardLayoutContext), paneId)?.widget) : undefined;
	const { accepted, message } = type
		? entryDropFeedback(type, dragged, bindings, parts)
		: emptyPaneDropFeedback(dragged);
	return (
		<div {...stylex.props(styles.feedback, accepted ? styles.accepted : styles.rejected)}>
			<span>{message}</span>
		</div>
	);
}

function entryDropFeedback(
	type: WidgetType,
	dragged: EntryDragData,
	bindings: readonly WidgetBinding[],
	parts: readonly PartEntry[] | undefined,
) {
	if (dragged.group) {
		const names = droppedGroupNames(type, dragged.group, parts);
		const count = unboundEntryNames(bindings, names).length;
		if (count > 0 && boundEntryCount(bindings) + count > entryLimit(type.id)) {
			return { accepted: false, message: widgetEntryLimitMessage(type.id) };
		}
		return {
			accepted: count > 0,
			message:
				count > 0
					? `Drop to add ${count} ${count === 1 ? 'entry' : 'entries'}`
					: names.length === 0
						? `${type.name} doesn't accept any entries in this group`
						: `${type.name} already shows all compatible entries in this group`,
		};
	}
	// A single entry can be bound again, ex. to draw a pose as a robot and a ghost
	const name = droppedEntryName(type, dragged, parts);
	const entry = getVisibleEntry(name);
	const accepted = acceptsDrop(type, name, entry, parts);
	if (accepted && type.optionFromEntry === undefined && boundEntryCount(bindings) >= entryLimit(type.id)) {
		return { accepted: false, message: widgetEntryLimitMessage(type.id) };
	}
	return {
		accepted,
		message: accepted ? (
			<>
				Drop to show <EntryName name={name} />
			</>
		) : entry ? (
			`${type.name} doesn't accept ${formatEntryType(entry.type)} entries`
		) : (
			<>
				{type.name} doesn&apos;t accept <EntryName name={name} />
			</>
		),
	};
}

function emptyPaneDropFeedback(dragged: EntryDragData) {
	const widget = droppedWidget(dragged);
	const type = widget && getWidgetType(widget.type);
	if (!type) {
		return {
			accepted: false,
			message: dragged.group ? (
				'No widget can show the entries in this group'
			) : (
				<>
					No widget can show <EntryName name={dragged.name} />
				</>
			),
		};
	}
	if (!dragged.group) {
		return {
			accepted: true,
			message: (
				<>
					Drop to show <EntryName name={dragged.field ?? dragged.name} /> in {type.name}
				</>
			),
		};
	}
	const count = droppedGroupNames(type, dragged.group).length;
	if (count > entryLimit(type.id)) {
		return { accepted: false, message: widgetEntryLimitMessage(type.id) };
	}
	return {
		accepted: true,
		// Widgets that don't take entries, ex. a controller's, show the group instead
		message:
			count === 0
				? `Drop to show ${type.name}`
				: `Drop to show ${count} ${count === 1 ? 'entry' : 'entries'} in ${type.name}`,
	};
}

function ReorderIndicator({
	from,
	drop,
	element,
}: {
	from: number;
	drop: EntryDropData;
	element: Element | undefined;
}) {
	const index = drop.index!;
	if (element === undefined || from === index) {
		return undefined;
	}

	// The dragged entry takes the hovered entry's position, so it goes after entries below it and before entries above it
	const after = from < index;
	const rect = element.getBoundingClientRect();
	// Fixed, so it's placed by the hovered element's viewport position no matter how the widget scrolls or nests it
	const position: ReorderPosition =
		drop.orientation === 'horizontal'
			? { left: (after ? rect.right : rect.left) - 1, top: rect.top, width: 2, height: rect.height }
			: { left: rect.left, top: (after ? rect.bottom : rect.top) - 1, width: rect.width, height: 2 };
	return (
		<div
			{...stylex.props(styles.reorder, styles.reorderAt(position.left, position.top, position.width, position.height))}
		/>
	);
}
