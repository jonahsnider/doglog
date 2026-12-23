import { createAtom } from '@tanstack/store';

type Choice = { name: string; extension?: string };
type Request = {
	fileName: string;
	choices: readonly Choice[];
	error: string | undefined;
	finish: (index?: number) => void;
};

export const queue = createAtom<Request[]>([]);

export function chooseParser(
	fileName: string,
	choices: readonly Choice[],
	signal: AbortSignal,
	error?: string,
): Promise<number | undefined> {
	if (signal.aborted || choices.length === 0) {
		return Promise.resolve(undefined);
	}
	return new Promise((resolve) => {
		const cancel = () => request.finish();
		const request: Request = {
			fileName,
			choices,
			error,
			finish(index) {
				signal.removeEventListener('abort', cancel);
				queue.set((items) => items.filter((item) => item !== request));
				resolve(index);
			},
		};
		signal.addEventListener('abort', cancel);
		queue.set((items) => [...items, request]);
	});
}
