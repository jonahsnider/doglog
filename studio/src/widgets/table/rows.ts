import type { Samples } from '@/data/samples';

/** Every time any of `sources` has a sample at, in order and without repeats, these are the table's rows */
export function mergeTimes(sources: readonly Samples[]): Float64Array {
	const total = sources.reduce((sum, samples) => sum + samples.length, 0);
	const merged = new Float64Array(total);
	let length = 0;
	const next = new Int32Array(sources.length);
	// Indexed loops, since this runs once per sample when a table mounts, and iterators would allocate each time
	for (;;) {
		// Pick the earliest next sample, there are usually only a few sources
		let time = Infinity;
		for (let source = 0; source < sources.length; source++) {
			const samples = sources[source]!;
			if (next[source]! < samples.length) {
				time = Math.min(time, samples.timestamps[next[source]!]!);
			}
		}
		if (time === Infinity) {
			return length === total ? merged : merged.slice(0, length);
		}
		merged[length++] = time;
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
