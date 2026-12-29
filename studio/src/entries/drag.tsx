import * as stylex from '@stylexjs/stylex';
import type { PartEntry } from '@doglog/dashboards/three/robot-parts';
import { type Draggable, PointerActivationConstraints } from '@dnd-kit/dom';
import { KeyboardSensor, PointerSensor } from '@dnd-kit/react';
import { BindingDragRegistration } from '@/entries/binding-drag-registration';
import { createContext, use, useRef } from 'react';
import { getVisibleEntry } from '@/data/data-store';
import type { EntrySection } from '@/entries/sections';
import { PaneInteractedContext } from '@/panes/pane-interaction';
import type { EntryDrop } from '@doglog/dashboards/widgets/bindings';
import type { WidgetBinding, WidgetType } from '@/widgets/widget-type';
import { acceptsDrop, acceptsEntry } from '@doglog/dashboards/widgets/widget-definition';

const styles = stylex.create({
	grab: { cursor: 'grab' },
});

export type EntryDragItem = {
	name: string;
	/** The only field of the struct `name`, from rows that show it, see `droppedEntryName()` */
	field?: string | undefined;
};

export type EntryDragData = EntryDragItem & {
	group?: readonly EntryDragItem[] | undefined;
	/** The pane whose widget the entry was dragged out of, `undefined` when it's from the entry browser */
	paneId?: string;
	/** The binding the entry was dragged out of, with `paneId` */
	bindingId?: string;
	/** The entry browser section the entry or group was dragged out of, `undefined` when it's from a widget */
	section?: EntrySection;
};

/**
 * The entry a widget binds when `dragged` is dropped on it. Rows showing a struct's only field bind the field to
 * widgets that can't show the struct, ex. an enum logged as a struct dropped on a graph.
 */
export function droppedEntryName(
	type: WidgetType,
	{ name, field }: EntryDragItem,
	parts?: readonly PartEntry[],
): string {
	return field !== undefined &&
		!acceptsDrop(type, name, getVisibleEntry(name), parts) &&
		acceptsDrop(type, field, getVisibleEntry(field), parts)
		? field
		: name;
}

export function droppedGroupNames(
	type: WidgetType,
	group: readonly EntryDragItem[],
	parts?: readonly PartEntry[],
): string[] {
	const names = new Set<string>();
	for (const item of group) {
		const name = droppedEntryName(type, item, parts);
		const entry = getVisibleEntry(name);
		if (entry && acceptsEntry(type, entry, parts)) {
			names.add(name);
		}
	}
	return [...names];
}

export type EntryOrientation = 'vertical' | 'horizontal';

/** Data of a widget, or of a widget's bound entry, that entries can be dropped on */
export type EntryDropData = EntryDrop & {
	/** How the widget lays out its entries, so the drop indicator is drawn on the side the entry moves to */
	orientation?: EntryOrientation;
};

export const entryPointerSensor = PointerSensor.configure({
	// Start once the pointer moves, so clicking a group still expands it. Touch waits for a hold like dnd-kit's default,
	// so swiping over rows, like to close the entry browser on phones, doesn't pick them up.
	activationConstraints: (event) =>
		event.pointerType === 'touch'
			? [new PointerActivationConstraints.Delay({ value: 250, tolerance: 5 })]
			: [new PointerActivationConstraints.Distance({ value: 5 })],
	// Rows for entries with children are mostly the expand button, allow dragging by it
	preventActivation: () => false,
});

/** The entry browser's tree uses Space, Enter, and the arrow keys itself, so its rows can't be picked up from the keyboard */
export const entryRowSensors = [entryPointerSensor];

const bindingSensors = [entryPointerSensor, KeyboardSensor];

/** Drag type of entries, accepted by widgets */
export const entryDragType = 'entry';

export function isEntryDrag(source: Draggable | null | undefined): source is Draggable<EntryDragData> {
	return source?.type === entryDragType;
}

/** Drag type of entry browser rows that can only be moved between its sections, ex. unsupported entries */
export const entryRowDragType = 'entry-row';

export function isEntryRowDrag(source: Draggable | null | undefined): source is Draggable<EntryDragData> {
	return source?.type === entryRowDragType;
}

/** Data of an entry browser row, entries and groups dragged from the entry browser can be dropped on it to move them to its section */
export type EntrySectionDropData = { section: EntrySection };

/** The pane and bindings of the widget being rendered, with the changes its legend can make to them */
export type WidgetBindings = {
	widgetType: string;
	paneId: string;
	bindings: readonly WidgetBinding[];
	/** Whether the widget's dashboard is locked, so its bindings can be hidden but not otherwise changed */
	locked: boolean;
	editing: boolean;
	remove: (bindingId: string) => void;
	setRole: (bindingId: string, role: string) => void;
	/** Draws the binding see-through on the field */
	setGhost: (bindingId: string, ghost: boolean) => void;
	connect: (sourceId: string, targetId: string) => void;
	disconnect: (sourceId: string, targetId: string) => void;
	toggleHidden: (bindingId: string) => void;
	/** `undefined` lets the widget pick the binding's color again */
	setColor: (bindingId: string, color: number | undefined) => void;
	/** Shows the binding as a robot too, `undefined` lets the widget pick its robot again */
	setRobot: (bindingId: string, robot: string | undefined) => void;
	setCamera: (bindingId: string, camera: WidgetBinding['camera']) => void;
};

export const WidgetBindingsContext = createContext<WidgetBindings | undefined>(undefined);

type BindingDragOptions = {
	orientation?: EntryOrientation;
	disabled?: boolean;
	/** The role an entry dropped on this one takes, ex. the section of a graph it's in */
	dropRole?: string;
};

/**
 * Lets the element showing a binding, ex. a table row, be dragged to reorder it or move it to another widget.
 * Attach `ref` to the element, and `handleRef` and `handleProps` to the part it's dragged by if the whole element
 * shouldn't be (ex. so values stay selectable). Render `registration` right after the element, as its sibling, so its
 * refs are attached when it registers.
 */
export function useBindingDrag(
	binding: Pick<WidgetBinding, 'id' | 'name'>,
	{ orientation = 'vertical', disabled = false, dropRole }: BindingDragOptions = {},
) {
	const widget = use(WidgetBindingsContext);
	const enabled = widget !== undefined && !widget.locked && !disabled;
	// Registering every entry of a dashboard's widgets is a large part of opening it, so it waits until the pane's hovered
	// or focused. Its entries can't be dragged before then, and they only take drops from the same pane.
	const interacted = use(PaneInteractedContext);
	const element = useRef<Element>(null);
	const handle = useRef<Element>(null);
	return {
		ref: (node: Element | null) => {
			element.current = node;
		},
		handleRef: (node: Element | null) => {
			handle.current = node;
		},
		handleStyle: enabled && styles.grab,
		// What dnd-kit adds once it's registered, so the handle can be reached and is announced the same way before then
		handleProps: enabled ? ({ tabIndex: 0, role: 'button', 'aria-roledescription': 'draggable' } as const) : {},
		registration: enabled && interacted && (
			<BindingDragRegistration
				binding={binding}
				widget={widget}
				element={element}
				handle={handle}
				orientation={orientation}
				dropRole={dropRole}
				type={entryDragType}
				sensors={bindingSensors}
			/>
		),
	};
}
