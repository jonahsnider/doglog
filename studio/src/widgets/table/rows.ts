import type { Samples } from '@/data/samples';

/**
 * Merge a table's sorted sample times into one row per distinct time, continuing where the last render stopped.
 * The returned view shares its buffer with subsequent updates, so only read it during the current render.
 */
export function createTimeMerger() {
	let previous: { samples: Samples; rewrites: number }[] = [];
	let next = new Int32Array();
	let times = new Float64Array();

	return (sources: readonly Samples[]): Float64Array => {
		if (
			sources.length !== previous.length ||
			sources.some((samples, i) => samples !== previous[i]!.samples || samples.rewrites !== previous[i]!.rewrites)
		) {
			previous = sources.map((samples) => ({ samples, rewrites: samples.rewrites }));
			next = new Int32Array(sources.length);
			// Entries often share a clock, so start with room for the longest one.
			const capacity = sources.reduce((max, samples) => Math.max(max, samples.length), 0);
			times = new Float64Array(capacity).subarray(0, 0);
		}

		// An entry can append in order but still be behind another entry. Redo just the overlapping rows.
		let earliest = Infinity;
		for (const [i, samples] of sources.entries()) {
			if (next[i]! < samples.length) {
				earliest = Math.min(earliest, samples.timestamps[next[i]!]!);
			}
		}
		if (earliest === Infinity) {
			return times;
		}
		if (times.length > 0 && earliest < times.at(-1)!) {
			times = times.subarray(0, countAtOrBefore(times, earliest));
			for (const [i, samples] of sources.entries()) {
				next[i] = samples.indexAtOrAfter(earliest);
			}
		}

		times = mergeTimes(sources, next, times);
		return times;
	};
}

function mergeTimes(sources: readonly Samples[], next: Int32Array, times: Float64Array<ArrayBuffer>) {
	let length = times.length;
	let merged = new Float64Array(times.buffer);
	// Indexed loops avoid allocating iterators for every row.
	for (;;) {
		// Tables usually have few enough sources to scan directly.
		let time = Infinity;
		for (let source = 0; source < sources.length; source++) {
			const samples = sources[source]!;
			if (next[source]! < samples.length) {
				time = Math.min(time, samples.timestamps[next[source]!]!);
			}
		}
		if (time === Infinity) {
			return merged.subarray(0, length);
		}

		if (length === 0 || time !== merged[length - 1]) {
			if (length === merged.length) {
				const grown = new Float64Array(Math.max(16, length * 2));
				grown.set(merged);
				merged = grown;
			}
			merged[length++] = time;
		}
		for (let source = 0; source < sources.length; source++) {
			const { timestamps, length: count } = sources[source]!;
			let index = next[source]!;
			while (index < count && timestamps[index] === time) {
				index++;
			}
			next[source] = index;
		}
	}
}

/** How many of the sorted `times` are at or before `time` */
export function countAtOrBefore(times: Float64Array, time: number): number {
	let low = 0;
	let high = times.length;
	while (low < high) {
		const middle = (low + high) >>> 1;
		if (times[middle]! <= time) {
			low = middle + 1;
		} else {
			high = middle;
		}
	}
	return low;
}
