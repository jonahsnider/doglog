import type { TimelineAnnotation, FieldShape } from './protocol.ts';
export type { TimelineAnnotation, FieldShape, FieldPoint } from './protocol.ts';
/** One input sample. Time is in seconds from the start of this source. */
export interface ProcessorSample {
	readonly name: string;
	readonly time: number;
	readonly value: unknown;
}

export type ProcessorValue = number | string | boolean | readonly number[] | readonly string[] | readonly boolean[];
export type ProcessorResult = Readonly<Record<string, ProcessorValue>> | void;

/** Studio loads a fresh module for each source and whenever its input history changes retroactively. */
export interface DataProcessor {
	process(
		sample: ProcessorSample,
		emitAnnotation: (group: string, annotation: TimelineAnnotation) => void,
		emitOverlay: (name: string, shapes: readonly FieldShape[]) => void,
	): ProcessorResult | Promise<ProcessorResult>;
}

export function defineProcessor(processor: DataProcessor): DataProcessor {
	return processor;
}
