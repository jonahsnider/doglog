import { useState, useEffect } from 'react';
type Loader<T> = (signal: AbortSignal) => Promise<T[]>;

export function useVariations<T>(load: Loader<T> | undefined) {
	const [result, setResult] = useState<{ load: Loader<T>; items: T[]; message?: string }>();
	useEffect(() => {
		if (!load) {
			return undefined;
		}
		const controller = new AbortController();
		const resolve = async () => {
			const items = await load(controller.signal).catch(() => undefined);
			if (controller.signal.aborted) {
				return;
			}
			if (items === undefined) {
				setResult({ load, items: [], message: 'Couldn’t load options' });
			} else {
				setResult({ load, items, ...(items.length === 0 && { message: 'No options available' }) });
			}
		};
		void resolve();
		return () => controller.abort();
	}, [load]);
	if (!load) {
		return undefined;
	}
	return result?.load === load ? result : { items: [], message: 'Loading…' };
}
