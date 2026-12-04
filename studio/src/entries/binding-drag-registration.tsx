import { type UseDraggableInput, useDraggable, useDroppable } from '@dnd-kit/react';
import { type RefObject, useId } from 'react';
import type { EntryDragData, EntryDropData, EntryOrientation, WidgetBindings } from '@/entries/drag';
import type { WidgetBinding } from '@/widgets/widget-type';

/** Registers a binding's element with dnd-kit while it's rendered, see `useBindingDrag()` */
export function BindingDragRegistration({
	binding,
	widget,
	element,
	handle,
	orientation,
	dropRole,
	type,
	sensors,
}: {
	binding: Pick<WidgetBinding, 'id' | 'name'>;
	widget: WidgetBindings;
	element: RefObject<Element | null>;
	handle: RefObject<Element | null>;
	orientation: EntryOrientation;
	dropRole: string | undefined;
	type: string;
	sensors: UseDraggableInput['sensors'];
}) {
	const { paneId } = widget;
	const id = useId();
	useDraggable<EntryDragData>({
		id,
		type,
		element,
		handle,
		// Pass the constraint on the source so other draggables can't reset it in the shared sensor registry.
		sensors,
		data: { name: binding.name, paneId, bindingId: binding.id },
	});
	useDroppable<EntryDropData>({
		id,
		element,
		// Entries dragged from elsewhere are added after the widget's other entries instead
		accept: (source) => source.type === type && source.data['paneId'] === paneId,
		// dnd-kit's `CollisionPriority.High`, above the widget's own drop target that contains it
		collisionPriority: 3,
		data: {
			paneId,
			index: widget.bindings.findIndex((other) => other.id === binding.id),
			orientation,
			role: dropRole,
		},
	});
	return null;
}
