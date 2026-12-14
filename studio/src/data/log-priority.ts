import { builtInPrefixes } from '@/data/live-priority';
import type { LogPriority, LogWorkerRequest } from '@/data/log-worker';

let visibleBindings: () => string[] = () => [];
let subscribe: (listener: () => void) => () => void = () => () => {};

export function setVisibleBindings(read: typeof visibleBindings, watch: typeof subscribe): void {
	visibleBindings = read;
	subscribe = watch;
}

export function logPriority(): LogPriority {
	return { names: visibleBindings(), prefixes: builtInPrefixes };
}

/** Catch edits and dashboard switches during download as well as during background decoding. */
export function followBindings(worker: Worker, initial: string[]): () => void {
	let previous = initial;
	const refresh = () => {
		const names = visibleBindings();
		if (names.length === previous.length && names.every((name, i) => name === previous[i])) {
			return;
		}
		previous = names;
		worker.postMessage({ kind: 'prioritize', names } satisfies LogWorkerRequest, []);
	};
	refresh();
	return subscribe(refresh);
}
