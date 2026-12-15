import { type RefObject, useLayoutEffect, useState } from 'react';

export type Size = { width: number; height: number };

/** An element's size in pixels, `undefined` until it's measured */
export function useSize(ref: RefObject<HTMLElement | null>): Size | undefined {
	const [size, setSize] = useState<Size>();

	useLayoutEffect(() => {
		const element = ref.current!;
		const measure = () => {
			const { clientWidth: width, clientHeight: height } = element;
			setSize((previous) => (previous?.width === width && previous.height === height ? previous : { width, height }));
		};
		// Apply pane size constraints before the first paint, including when revealing a hidden dashboard.
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);

	return size;
}
