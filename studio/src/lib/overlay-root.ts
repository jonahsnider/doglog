import { createContext, use } from 'react';

/** Where popups drawn over the page go, set for widgets in an extension's frame, which have their own shadow root */
export const OverlayRootContext = createContext<Element | undefined>(undefined);

export function useOverlayRoot(): Element {
	return use(OverlayRootContext) ?? document.body;
}

/** The element at a point in the window, including inside the shadow root `within` is in */
export function elementAt(within: Element, x: number, y: number): Element | null {
	const root = within.getRootNode();
	return (root instanceof ShadowRoot ? root : document).elementFromPoint(x, y);
}
