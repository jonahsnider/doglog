import type { PreviewEntry } from 'wpilog-parser';
import { hasValues, type Target } from '@/data/parse-log';
import { historyCutoff, lastAtOrBefore } from '@/data/samples';
import { groupBy } from '@/lib/group-by';

export type PendingEntry = { entry: PreviewEntry; target: NonNullable<Target>; repeated: boolean };

/** Studio starts each topic again when it continues a recording. Combine its runs before
 * choosing a cutoff so only one value per topic survives from before the cutoff. */
function combineRuns(runs: PendingEntry[]): PendingEntry {
	const first = runs[0]!;
	if (runs.length === 1) {
		return first;
	}
	const length = runs.reduce((total, { entry }) => total + entry.length, 0);
	const timestamps = new Float64Array(length);
	const payloadOffsets = new Float64Array(length);
	const payloadSizes = new Uint32Array(length);
	let at = 0;
	for (const { entry } of runs) {
		timestamps.set(entry.timestamps.subarray(0, entry.length), at);
		payloadOffsets.set(entry.payloadOffsets.subarray(0, entry.length), at);
		payloadSizes.set(entry.payloadSizes.subarray(0, entry.length), at);
		at += entry.length;
	}
	return {
		target: first.target,
		repeated: false,
		entry: { ...first.entry, length, recordCount: length, timestamps, payloadOffsets, payloadSizes },
	};
}

const total = (items: PreviewEntry[]) => items.reduce((sum, entry) => sum + entry.length, 0);

/** Skip old payloads before decoding a fully indexed recording. The final trim on
 * Studio's clock also covers entries that need sorting or can't be indexed as samples. */
export function liveHistory(unread: PendingEntry[], limit: number): PendingEntry[] {
	const groups = groupBy(unread, ({ entry, target }) => (target.kind === 'samples' ? entry.name : entry));
	const pending = Array.from(groups.values(), combineRuns);
	const entries = pending.flatMap(({ entry, target }) =>
		target.kind === 'samples' && hasValues(entry.type) ? [entry] : [],
	);
	if (total(entries) <= limit) {
		return pending;
	}
	const ordered = entries.filter(({ timestamps, length }) => {
		for (let i = 1; i < length; i++) {
			if (timestamps[i]! < timestamps[i - 1]!) {
				return false;
			}
		}
		return true;
	});
	const count = total(ordered);
	if (count > limit) {
		const cutoff = historyCutoff(ordered, count - limit * 0.9);
		for (const entry of ordered) {
			const first = lastAtOrBefore(entry.timestamps, entry.length, cutoff);
			if (first > 0) {
				entry.timestamps = entry.timestamps.slice(first, entry.length);
				entry.payloadOffsets = entry.payloadOffsets.subarray(first, entry.length);
				entry.payloadSizes = entry.payloadSizes.subarray(first, entry.length);
				entry.length -= first;
				entry.recordCount = entry.length;
			}
		}
	}
	return pending;
}
