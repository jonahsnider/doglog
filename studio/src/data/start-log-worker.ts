let spare: Worker | undefined;

/** Load the worker while the file picker is open. Discard it if the picker is canceled or left open. */
export function prepareLogWorker(): void {
	if (spare) {
		return;
	}
	const worker = startLogWorker();
	spare = worker;
	const discard = () => {
		if (spare === worker) {
			worker.terminate();
			spare = undefined;
		}
	};
	worker.addEventListener('error', discard, { once: true });
	setTimeout(discard, 30000);
}

export function startLogWorker(): Worker {
	if (spare) {
		const worker = spare;
		spare = undefined;
		return worker;
	}
	return new Worker(new URL('./log-worker.ts', import.meta.url), { type: 'module' });
}
