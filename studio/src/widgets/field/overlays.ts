import { fieldOverlayKeys } from '@doglog/dashboards/widgets/widget-info';
import { useSelector } from '@tanstack/react-store';
import { useEffect } from 'react';
import { useTimeRange, useVisibleEntries } from '@/data/data-store';
import { activeFieldOverlays, fieldOverlays, frameAt, type Overlay } from '@/extensions/field-overlays';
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

export type Drawing = { key: string; extensionId: string; shape: FieldShape; click: (() => void) | undefined };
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
			const click = clickHandler(group, shape, origin);
			drawings.push({ key: `${group.owner}:${group.key}:${index}`, extensionId: group.extensionId, shape, click });
		}
	}
	return drawings;
}

function clickHandler(group: Overlay, { id, seekTime }: FieldShape, origin: number) {
	if (seekTime === undefined && (id === undefined || group.data)) {
		return undefined;
	}
	return () => {
		if (seekTime !== undefined) {
			seek(origin + Math.round(seekTime * 1e6));
		}
		if (id !== undefined && !group.data) {
			group.click({ name: group.name, id });
		}
	};
}
