import { createAtom } from '@tanstack/store';
import { useSelector } from '@tanstack/react-store';
import { useSyncExternalStore } from 'react';
import { getSourceData, subscribeData } from '@/data/data-store';
import type { DataSet } from '@/data/data-set';
import type { TunableValue } from './tunables';

export type TuningValues = Readonly<Record<string, TunableValue>>;
export type TuningChange = { time: number; before: TuningValues; after: TuningValues };
type History = { previous: TuningValues; changes: readonly TuningChange[] };

const histories = new WeakMap<DataSet, ReturnType<typeof createAtom<History>>>();
function history(data: DataSet) {
	let store = histories.get(data);
	if (!store) {
		store = createAtom<History>({ previous: {}, changes: [] });
		histories.set(data, store);
	}
	return store;
}

export function recordTuning(data: DataSet, change: TuningChange) {
	history(data).set(({ previous, changes }) => ({
		previous: { ...previous, ...change.before },
		changes: [...changes, change],
	}));
}

/** Each live session owns its history, including while a log is shown instead. */
export function useTuningHistory() {
	return useSelector(history(useSyncExternalStore(subscribeData, getSourceData)));
}
