import { fieldOverlayKeys } from '@doglog/dashboards/widgets/widget-info';
import { useSelector } from '@tanstack/react-store';
import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';
import { useTimeRange, useVisibleEntries } from '@/data/data-store';
import { activeFieldOverlays, fieldOverlays, frameAt, type Overlay } from '@/extensions/field-overlays';
import type { FieldViewProps } from './field';
import { overlayGesture, type OverlayTarget } from './overlay-gesture';
import { isOnField, toBlueWall, type FieldPoint, type FieldCoordinates } from './geometry';
import { seek } from '@/timeline/timeline';
import type { FieldShape } from '../../../../packages/extension-sdk/src/protocol';
const nothing: ReadonlySet<string> = new Set();
// Options can also come from synced dashboards. Don't retain every selection ever received.
const selections = new Map<string, ReadonlySet<string>>();

export function selection(value: string | undefined): ReadonlySet<string> {
	if (value === undefined || value === '[]') {
		return nothing;
	}
	let selected = selections.get(value);
	if (!selected) {
		selected = new Set(fieldOverlayKeys(value));
		if (selections.size >= 64) {
			selections.delete(selections.keys().next().value!);
		}
		selections.set(value, selected);
	}
	return selected;
}

/** Overlays are only mounted while some are selected, so other fields don't listen for data or theme changes */
export function hasOverlays(value: string | undefined): boolean {
	return selection(value).size > 0;
}

export function useOverlayDemand(value: string | undefined) {
	useEffect(() => {
		const selected = selection(value);
		if (selected.size === 0) {
			return undefined;
		}
		function change(delta: number) {
			activeFieldOverlays.set((current) => {
				const next = new Map(current);
				for (const key of selected) {
					const count = (next.get(key) ?? 0) + delta;
					if (count > 0) {
						next.set(key, count);
					} else {
						next.delete(key);
					}
				}
				return next;
			});
		}
		change(1);
		return () => change(-1);
	}, [value]);
}

export type Drawing = { key: string; extensionId: string; shape: FieldShape; target: OverlayTarget | undefined };
export function useFieldOverlays(value: string | undefined, time: number | undefined): Drawing[] {
	const groups = useSelector(fieldOverlays);
	const sources = useVisibleEntries();
	const start = useTimeRange()?.start ?? 0;
	const selected = selection(value);
	const drawings: Drawing[] = [];
	for (const group of groups) {
		if (!selected.has(group.key) || (group.data && !sources.some((item) => item.data === group.data))) {
			continue;
		}
		const origin = group.data ? group.origin + group.data.offset : start;
		const shapes = group.data ? frameAt(group.frames, ((time ?? -Infinity) - origin) / 1e6) : group.shapes;
		for (const [index, shape] of shapes.entries()) {
			const target = overlayTarget(group, shape, origin);
			drawings.push({ key: `${group.owner}:${group.key}:${index}`, extensionId: group.extensionId, shape, target });
		}
	}
	return drawings;
}

function overlayTarget(
	group: Overlay,
	{ id, seekTime, draggable }: FieldShape,
	origin: number,
): OverlayTarget | undefined {
	if (seekTime === undefined && (id === undefined || group.data)) {
		return undefined;
	}
	const { name } = group;
	return {
		click(point) {
			if (seekTime !== undefined) {
				seek(origin + Math.round(seekTime * 1e6));
			}
			if (id !== undefined && !group.data) {
				group.send({ type: 'fieldOverlayClick', click: { name, id, ...point } });
			}
		},
		...(draggable === true &&
			id !== undefined &&
			!group.data && {
				drag: (phase, point) => group.send({ type: 'fieldOverlayDrag', drag: { name, id, phase, ...point } }),
			}),
	};
}

export type ShapePress = (event: globalThis.PointerEvent, target: OverlayTarget, hit?: FieldPoint) => void;

export function useOverlayGestures(
	{ options, annotations, season: size }: FieldViewProps,
	project: (event: Pick<PointerEvent, 'clientX' | 'clientY'>) => FieldPoint | undefined,
) {
	const value = annotations.tool ? undefined : options['overlays'];
	const coordinates: FieldCoordinates = options['coordinates'] === 'center' ? 'center' : 'blue-wall';
	const active = useRef<ReturnType<typeof overlayGesture> | undefined>(undefined);
	const position = (event: Pick<PointerEvent, 'clientX' | 'clientY'>) => {
		const point = project(event);
		if (!point || !isOnField(point, size)) {
			return undefined;
		}
		return toBlueWall({ x: point.x, y: point.y }, coordinates, size);
	};
	// A double-click resets the view. Keep the two most recent field clicks cancellable until then.
	const pending = useRef<number[]>([]);
	const clearClicks = (count = pending.current.length) => {
		for (const timer of pending.current.splice(-count)) {
			window.clearTimeout(timer);
		}
	};
	const cancel = () => {
		active.current?.cancel();
		active.current = undefined;
	};
	const reset = () => {
		cancel();
		clearClicks();
	};
	// oxlint-disable-next-line react/exhaustive-effect-dependencies -- Cancel only when the field, tool or selection changes.
	useEffect(() => reset, [value, coordinates, size]);
	const cancelPointer = (event: PointerEvent) => {
		if (active.current?.pointerId === event.pointerId) {
			cancel();
		}
	};
	return {
		start: (event: PointerEvent) => {
			if (!hasOverlays(value)) {
				return;
			}
			cancel();
			if (event.button !== 0 || !event.isPrimary) {
				return;
			}
			const point = position(event);
			if (!point) {
				return;
			}
			active.current = overlayGesture(event, point, {
				click(at) {
					const timer = window.setTimeout(() => {
						pending.current = pending.current.filter((id) => id !== timer);
						for (const group of fieldOverlays.get()) {
							if (!group.data && selection(value).has(group.key)) {
								group.send({ type: 'fieldClick', click: { name: group.name, ...at } });
							}
						}
					}, 350);
					pending.current.push(timer);
				},
			});
		},
		// The hit shape takes precedence over the field press recorded during capture.
		press: (event: globalThis.PointerEvent, target: OverlayTarget, hit?: FieldPoint) => {
			if (event.button !== 0 || !event.isPrimary) {
				return;
			}
			const point = project(event) ?? hit;
			if (!point) {
				return;
			}
			active.current = overlayGesture(event, toBlueWall({ x: point.x, y: point.y }, coordinates, size), target);
		},
		handlers: {
			onPointerMoveCapture: (event: PointerEvent) => {
				const gesture = active.current;
				if (gesture?.pointerId !== event.pointerId) {
					return;
				}
				// Orbit controls listen on the document.
				if (gesture.draggable) {
					event.stopPropagation();
				}
				gesture.move(event, gesture.draggable ? position(event) : undefined);
			},
			onPointerUpCapture: (event: PointerEvent) => {
				const gesture = active.current;
				if (gesture?.pointerId !== event.pointerId) {
					return;
				}
				active.current = undefined;
				gesture.finish(event, gesture.draggable ? position(event) : undefined);
			},
			onDoubleClickCapture: (event: MouseEvent) => {
				clearClicks(2);
				if (annotations.tool) {
					event.stopPropagation();
				}
			},
			onPointerCancelCapture: cancelPointer,
			onLostPointerCaptureCapture: cancelPointer,
		},
		coordinates,
	};
}
