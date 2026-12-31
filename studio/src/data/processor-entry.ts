import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { createSamples, type Samples } from './samples';
import type { Entry } from './data-store';

export class ProcessorEntry implements Entry {
	readonly name: string;
	readonly type: string;
	readonly kind: Entry['kind'];
	readonly metadata = {};
	readonly history: Samples;
	readonly inputs: readonly Entry[];
	readonly ready: (signal: AbortSignal) => Promise<void>;
	private readonly demand: () => void;

	constructor(
		name: string,
		type: string,
		demand: () => void,
		ready: (signal: AbortSignal) => Promise<void>,
		inputs: readonly Entry[] = [],
	) {
		this.name = name;
		this.inputs = inputs;
		this.type = type;
		this.kind = getEntryKind(type);
		this.history = createSamples(this.kind);
		this.demand = demand;
		this.ready = ready;
	}

	get samples(): Samples {
		this.demand();
		return this.history;
	}
}
