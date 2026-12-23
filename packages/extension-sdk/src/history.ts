import type { Columns, TimeRange } from './protocol.ts';

export type Samples<T> = Columns<T> & {
	readonly length: number;
	readonly chunks: readonly Columns<T>[];
	readonly valueAt: (time: number) => T | undefined;
};

function upperBound(length: number, before: (index: number) => boolean) {
	let low = 0;
	let high = length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (before(mid)) low = mid + 1;
		else high = mid;
	}
	return low;
}

// Merge similarly sized tails so live updates keep logarithmically many chunks.
// Only flatten the columns if the widget reads them.
export function append<T>(previous: Samples<T> | undefined, delta: Columns<T>): Samples<T> {
	const chunks = previous ? [...previous.chunks] : [];
	let tail = delta;
	while (chunks.length && chunks.at(-1)!.timestamps.length < 2 * tail.timestamps.length) {
		const left = chunks.pop()!;
		tail = { timestamps: [...left.timestamps, ...tail.timestamps], values: [...left.values, ...tail.values] };
	}
	if (tail.timestamps.length) chunks.push(freeze(tail));
	return history(chunks);
}

function freeze<T>(chunk: Columns<T>) {
	Object.freeze(chunk.timestamps);
	Object.freeze(chunk.values);
	return Object.freeze(chunk);
}

export function inRange<T>(samples: Samples<T> | undefined, range: TimeRange | undefined) {
	if (!samples || !range) return samples;
	const chunks: Columns<T>[] = [];
	for (const chunk of samples.chunks) {
		const { timestamps, values } = chunk;
		if (timestamps[0]! > range.end) break;
		if (timestamps.at(-1)! < range.start) continue;
		const start = upperBound(timestamps.length, (i) => timestamps[i]! < range.start);
		const end = upperBound(timestamps.length, (i) => timestamps[i]! <= range.end);
		if (start < end)
			chunks.push(
				start === 0 && end === timestamps.length
					? chunk
					: freeze({ timestamps: timestamps.slice(start, end), values: values.slice(start, end) }),
			);
	}
	return history(chunks);
}

function history<T>(chunks: Columns<T>[]): Samples<T> {
	Object.freeze(chunks);

	let timestamps: readonly number[] | undefined;
	let values: readonly T[] | undefined;
	return Object.freeze({
		length: chunks.reduce((n, chunk) => n + chunk.timestamps.length, 0),
		chunks,
		get timestamps() {
			return (timestamps ??=
				chunks.length === 1 ? chunks[0]!.timestamps : Object.freeze(chunks.flatMap((c) => c.timestamps)));
		},
		get values() {
			return (values ??= chunks.length === 1 ? chunks[0]!.values : Object.freeze(chunks.flatMap((c) => c.values)));
		},
		valueAt(time: number) {
			const chunk = chunks[upperBound(chunks.length, (i) => chunks[i]!.timestamps[0]! <= time) - 1];
			if (!chunk) return undefined;
			return chunk.values[upperBound(chunk.timestamps.length, (i) => chunk.timestamps[i]! <= time) - 1];
		},
	});
}
