import { useSelector } from '@tanstack/react-store';
import { useSource } from '@/data/source';
import { sourceList, sourcesStore } from '@/data/source-store';
import { pinName } from '@/widgets/source-entries';
import type { WidgetBinding } from '@/widgets/widget-type';

/** Why a widget has no data, see `useNoData()` */
export type NoDataState = { reason: string | undefined };

/**
 * Whether none of a widget's bindings has data, and why: no source is open, the source they're all pinned to isn't
 * open or doesn't have them, or no visible source does. `undefined` while any binding has data.
 */
export function useNoData(bindings: readonly WidgetBinding[]): NoDataState | undefined {
	const source = useSource();
	const openPins = sourceList(useSelector(sourcesStore)).map((open) => pinName(open));
	if (!source) {
		return { reason: undefined };
	}
	if (bindings.length === 0 || bindings.some((binding) => binding.entry !== undefined)) {
		return undefined;
	}
	const names = new Set(bindings.map((binding) => binding.name));
	const what = names.size === 1 ? bindings[0]!.name : "any of this widget's entries";
	const pins = new Set(bindings.map((binding) => binding.pin));
	const [pin] = pins;
	if (pins.size === 1 && pin !== undefined) {
		return { reason: openPins.includes(pin) ? `${pin} doesn't have ${what}.` : `${pin} isn't open.` };
	}
	return { reason: `No visible source has ${what}.` };
}

/** "No data" and why in one line, ex. for a list's empty text */
export function noDataText(state: NoDataState): string {
	return state.reason === undefined ? 'No data' : `No data. ${state.reason}`;
}
