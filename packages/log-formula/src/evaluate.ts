import { compiledPlans, type Plan } from './check.ts';
import type { FunctionState, TimeContext } from './nodes.ts';

/** Samples as columns, timestamps in µs and sorted. Values are strings for string entries, see `CheckOptions.types`. */
export type Series = {
	readonly timestamps: ArrayLike<number>;
	readonly values: ArrayLike<number | string>;
	readonly length: number;
};

/** From `start` up to but not including `end`, in µs */
export type TimeRange = { readonly start: number; readonly end: number };

export type EvaluateOptions = {
	/** Longest time (µs) between values before functions of change over time start over, 500 ms by default */
	readonly maxGap?: number;
	/** When nothing was received, sorted, ex. a live session's disconnects */
	readonly gaps?: readonly TimeRange[];
	/** Only evaluate in these ranges, sorted, every time by default */
	readonly ranges?: readonly TimeRange[];
};

/** Evaluates a formula as its inputs' samples arrive, see `docs/evaluation.md` */
export type Evaluator = {
	/** Calculate values for samples added to `inputs` since the last call, keyed by the plan's `inputs` */
	sync(inputs: Readonly<Record<string, Series>>): { readonly restarted: boolean };
	/** Start over at the next `sync()`, ex. after an input's samples changed */
	reset(): void;
	/**
	 * The result in the plan's unit, `NaN` where it's undefined. A struct's fields are in a row for each sample, in the
	 * order of `Plan.struct`'s fields, so `values` has `fields.length` values per timestamp.
	 */
	readonly output: { readonly timestamps: Float64Array; readonly values: Float64Array; readonly length: number };
};

function timeContext(ranges: readonly TimeRange[] | undefined): TimeContext {
	if (ranges === undefined) {
		return { rangeIndex: () => 0, secondsInRanges: (from, to) => (to - from) / 1_000_000 };
	}
	// Index of the last range starting at or before `time`, or -1
	const before = (time: number) => {
		let low = 0;
		let high = ranges.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (ranges[middle]!.start <= time) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		return low - 1;
	};
	return {
		rangeIndex: (time) => {
			const index = before(time);
			return index >= 0 && time < ranges[index]!.end ? index : -1;
		},
		secondsInRanges: (from, to) => {
			let total = 0;
			for (let index = Math.max(0, before(from)); index < ranges.length && ranges[index]!.start < to; index++) {
				const { start, end } = ranges[index]!;
				total += Math.max(0, Math.min(end, to) - Math.max(start, from));
			}
			return total / 1_000_000;
		},
	};
}

/** Create an evaluator for a plan without errors */
export function createEvaluator(plan: Plan, options: EvaluateOptions = {}): Evaluator {
	const compiled = compiledPlans.get(plan);
	if (compiled === undefined) {
		throw new Error(plan.errors[0]?.message ?? "The plan wasn't made by check().");
	}
	const { nodes, inputCount, scale, offset } = compiled;
	// Strings from inputs get IDs after the formula's own, and `texts` has each ID's string
	const strings = new Map(compiled.strings);
	const texts = [...strings.keys()];
	const { maxGap = 500_000, gaps = [], ranges } = options;
	const context = timeContext(ranges);
	const results = compiled.fields ?? [nodes.length - 1];
	const resultInputs = [...new Set(results.flatMap((node) => nodes[node]!.inputs))];

	let timestamps = new Float64Array(64);
	let values = new Float64Array(64 * results.length);
	let length = 0;
	// Per input: samples read, its latest value, and whether it was logged at the time being calculated
	let read: number[];
	let latest: (number | string)[];
	let seen: boolean[];
	const changed: boolean[] = Array.from({ length: inputCount }, () => false);
	// Per node: its latest value, and its state and when it last stepped for functions of change over time
	let nodeValues: Float64Array;
	let states: (FunctionState | undefined)[];
	let stepped: number[];
	let lastTime: number;

	const reset = () => {
		length = 0;
		read = Array.from({ length: inputCount }, () => 0);
		latest = Array.from({ length: inputCount }, () => Number.NaN);
		seen = Array.from({ length: inputCount }, () => false);
		nodeValues = new Float64Array(nodes.length).fill(Number.NaN);
		states = nodes.map((node) => (node.kind === 'state' ? node.create() : undefined));
		stepped = nodes.map(() => Number.NaN);
		lastTime = Number.NEGATIVE_INFINITY;
		for (const [index, node] of nodes.entries()) {
			if (node.kind === 'constant') {
				nodeValues[index] = node.value;
			}
		}
	};
	reset();

	const crossesGap = (from: number, to: number, ignoresMaxGap: boolean) =>
		gaps.some((gap) => gap.start < to && gap.end > from) ||
		(!ignoresMaxGap && context.secondsInRanges(from, to) * 1_000_000 > maxGap);

	const push = (time: number, inRange: boolean) => {
		if (length === timestamps.length) {
			const grownTimestamps = new Float64Array(length * 2);
			grownTimestamps.set(timestamps);
			timestamps = grownTimestamps;
			const grownValues = new Float64Array(length * 2 * results.length);
			grownValues.set(values);
			values = grownValues;
		}
		timestamps[length] = time;
		for (const [field, node] of results.entries()) {
			values[length * results.length + field] = inRange ? (nodeValues[node]! - offset) / scale : Number.NaN;
		}
		length++;
	};

	/** Calculate the nodes whose inputs were logged at `time` */
	const calculate = (time: number) => {
		const inRange = context.rangeIndex(time) !== -1;
		for (const [index, node] of nodes.entries()) {
			if (
				node.kind === 'constant' ||
				!node.inputs.some((input) => changed[input]) ||
				!node.inputs.every((input) => seen[input])
			) {
				continue;
			}
			switch (node.kind) {
				case 'input': {
					const value = latest[node.input]!;
					if (typeof value === 'string') {
						let id = strings.get(value);
						if (id === undefined) {
							id = texts.push(value) - 1;
							strings.set(value, id);
						}
						nodeValues[index] = id;
					} else {
						nodeValues[index] = Number.isFinite(value) ? value * node.scale + node.offset : Number.NaN;
					}
					break;
				}
				case 'map':
					nodeValues[index] = node.apply(node.children.map((child) => nodeValues[child]!));
					break;
				case 'text': {
					// A missing value isn't a string's ID
					const args = node.children.map((child) => texts[nodeValues[child]!]);
					nodeValues[index] = args.every((arg) => arg !== undefined) ? node.apply(args) : Number.NaN;
					break;
				}
				case 'state': {
					const args = node.children.map((child) => nodeValues[child]!);
					const state = states[index]!;
					if (!inRange) {
						// Paused, outside the time ranges
						nodeValues[index] = Number.NaN;
						break;
					}
					if (args.some((arg) => !Number.isFinite(arg))) {
						state.reset?.();
						stepped[index] = Number.NaN;
						nodeValues[index] = Number.NaN;
						break;
					}
					if (!Number.isNaN(stepped[index]!) && crossesGap(stepped[index]!, time, node.ignoresMaxGap)) {
						state.reset?.();
					}
					stepped[index] = time;
					nodeValues[index] = state.step(time, args, context);
					break;
				}
			}
			if (!Number.isFinite(nodeValues[index]!)) {
				nodeValues[index] = Number.NaN;
			}
		}
		if (resultInputs.every((input) => seen[input])) {
			push(time, inRange);
		}
	};

	const process = (series: readonly Series[]) => {
		for (;;) {
			let time = Number.POSITIVE_INFINITY;
			for (const [input, samples] of series.entries()) {
				if (read[input]! < samples.length) {
					time = Math.min(time, samples.timestamps[read[input]!]!);
				}
			}
			if (time === Number.POSITIVE_INFINITY) {
				return;
			}
			for (const [input, samples] of series.entries()) {
				changed[input] = false;
				// The last of an input's samples at the same time wins
				while (read[input]! < samples.length && samples.timestamps[read[input]!]! === time) {
					latest[input] = samples.values[read[input]!]!;
					read[input]!++;
					changed[input] = true;
					seen[input] = true;
				}
			}
			lastTime = time;
			calculate(time);
		}
	};

	return {
		sync(inputs) {
			const series = plan.inputs.map((path) => {
				const samples = inputs[path];
				if (samples === undefined) {
					throw new Error(`Missing input ${path}`);
				}
				return samples;
			});
			// Samples before ones already calculated, or removed ones, change the past
			const restarted = series.some(
				(samples, input) =>
					samples.length < read[input]! ||
					(read[input]! < samples.length && samples.timestamps[read[input]!]! <= lastTime),
			);
			if (restarted) {
				reset();
			}
			process(series);
			return { restarted };
		},
		reset,
		get output() {
			return { timestamps, values, length };
		},
	};
}
