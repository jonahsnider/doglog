import type { Entry } from '@/data/data-store';
import type { DataSet } from '@/data/data-set';
import type { Samples, Value } from '@/data/samples';
import { ProcessorEntry } from '@/data/processor-entry';
import type { ProcessorSample } from '../../../packages/extension-sdk/src/processor';
import type { ExtensionProcessor } from './manifest';
import * as z from 'zod';

type Input = { name: string; samples: Samples; index: number; rewrites: number };
type Batch = { timestamps: number[]; samples: ProcessorSample[] };
type Runner = (samples: ProcessorSample[]) => Promise<Record<string, unknown>>;
export type ProcessorHost = {
	start(signal: AbortSignal): Promise<Runner>;
	error(error: unknown): void;
	publish(response: Record<string, unknown>, origin: number): void;
	reset(): void;
	dispose(): void;
};

function batch(inputs: Input[], origin: number): Batch {
	const timestamps: number[] = [];
	const samples: ProcessorSample[] = [];
	while (samples.length < 1024) {
		let next: Input | undefined;
		let time = Infinity;
		for (const input of inputs) {
			if (input.index < input.samples.length && input.samples.timestamps[input.index]! < time) {
				next = input;
				time = input.samples.timestamps[input.index]!;
			}
		}
		if (!next) {
			break;
		}
		timestamps.push(time);
		samples.push({ name: next.name, time: (time - origin) / 1e6, value: next.samples.value(next.index++) });
	}
	return { timestamps, samples };
}

const row = z.record(z.string(), z.unknown());
function valid(kind: Entry['kind'], value: unknown): value is Value {
	if (kind.endsWith('[]')) {
		const scalar = kind.slice(0, -2);
		return Array.isArray(value) && value.every((item) => typeof item === scalar);
	}
	return typeof value === kind;
}

export function createRun(data: DataSet, processor: ExtensionProcessor, entries: Entry[], host: ProcessorHost) {
	const outputs = new Map<string, ProcessorEntry>();
	let controller: AbortController | undefined;
	let runner: Promise<Runner> | undefined;
	let inputs: Input[] = [];
	let origin: number | undefined;
	let last = -Infinity;
	let pending: Promise<void> | undefined;
	let demanded = false;
	let disposed = false;

	function reset() {
		controller?.abort();
		controller = undefined;
		runner = undefined;
		pending = undefined;
		last = -Infinity;
		for (const output of outputs.values()) {
			output.history.clear();
		}
		host.reset();
		data.changed();
	}

	function accept(response: Record<string, unknown>, timestamps: number[], start: number) {
		const results: unknown = response['results'];
		if (response['kind'] !== 'results' || !Array.isArray(results) || results.length !== timestamps.length) {
			throw new Error('Invalid processor response.');
		}
		for (const [index, result] of results.entries()) {
			if (result === undefined) {
				continue;
			}
			for (const [name, value] of Object.entries(row.parse(result))) {
				const output = outputs.get(name);
				if (!output || !valid(output.kind, value)) {
					throw new Error(`Invalid processor output "${name}".`);
				}
				output.history.push(timestamps[index]!, value);
			}
		}
		host.publish(response, start);
		data.changed();
	}

	async function pump(signal: AbortSignal, start: number) {
		try {
			const { timestamps, samples } = batch(inputs, start);
			last = timestamps.at(-1)!;
			runner ??= host.start(signal);
			const run = await runner;
			if (signal.aborted) {
				return;
			}
			const response = await run(samples);
			if (signal.aborted) {
				return;
			}
			accept(response, timestamps, start);
			pending = undefined;
			update();
		} catch (error) {
			if (!signal.aborted) {
				reset();
				disposed = true;
				host.error(error);
			}
		}
	}

	function update() {
		if (disposed || !demanded || data.start === undefined) {
			return;
		}
		const sources = entries.map((entry) => entry.samples);
		if (
			controller &&
			(origin !== data.start ||
				inputs.some(
					({ samples, index, rewrites }, i) =>
						samples !== sources[i] ||
						samples.rewrites !== rewrites ||
						(index < samples.length && samples.timestamps[index]! < last),
				))
		) {
			reset();
		}
		if (!controller) {
			controller = new AbortController();
			origin = data.start;
			inputs = sources.map((samples, i) => ({
				name: processor.inputs[i]!,
				samples,
				index: 0,
				rewrites: samples.rewrites,
			}));
		}
		if (!pending && !controller.signal.aborted && inputs.some(({ samples, index }) => index < samples.length)) {
			pending = pump(controller.signal, data.start);
		}
	}

	function demand() {
		if (!demanded) {
			demanded = true;
			update();
		}
	}

	// One-shot readers need the requested input history, even if the processor emits no rows.
	// Wait for upstream processors first so their output lengths include the requested samples.
	async function ready(signal: AbortSignal): Promise<void> {
		signal.throwIfAborted();
		const upstream = entries.filter((entry) => entry instanceof ProcessorEntry);
		if (upstream.length > 0) {
			await Promise.all(upstream.map((entry) => entry.ready(signal)));
		}
		signal.throwIfAborted();
		if (disposed) {
			throw new Error('The processor is no longer available.');
		}
		demanded = true;
		update();
		const generation = controller;
		const lengths = inputs.map(({ samples }) => samples.length);
		for (let current = pending; current; current = pending) {
			// batch() advances the cursors before the worker replies. New live samples
			// may already be in the next batch by the time this one completes.
			const complete = inputs.every(({ index }, i) => index >= lengths[i]!);
			// oxlint-disable no-await-in-loop -- A stateful worker processes one batch at a time.
			// react-doctor-disable-next-line react-doctor/async-await-in-loop -- The next batch depends on this one.
			await current;
			// oxlint-enable no-await-in-loop
			signal.throwIfAborted();
			if (disposed || controller !== generation) {
				throw new Error('Processor history changed during the command.');
			}
			if (complete) {
				break;
			}
		}
	}

	for (const [name, type] of Object.entries(processor.outputs ?? {})) {
		outputs.set(name, new ProcessorEntry(name, type, demand, ready, entries));
	}
	return {
		entries,
		outputs: [...outputs.values()],
		update,
		demand,
		dispose() {
			disposed = true;
			controller?.abort();
			host.dispose();
		},
	};
}
