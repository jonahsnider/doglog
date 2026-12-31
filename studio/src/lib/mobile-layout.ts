import type { PaneNode } from '@doglog/dashboards/panes/layout';
import { createAtom } from '@tanstack/store';
import { useMediaQuery } from '@/hooks/use-media-query';

// Keep the phone layout in landscape, when the viewport can be wider than the sidebar's mobile breakpoint.
// An extension's frame is often narrow on a desktop, so there it only depends on the pointer.
export const mobileLayoutQuery =
	import.meta.env.VITE_DOGLOG_WIDGETS === '1'
		? '(pointer: coarse)'
		: '(width < 800px), (pointer: coarse) and (height < 480px)';

/** Where a phone dashboard puts its pane tabs, in the top bar, see `PhonePanes` */
export const paneTabsSlot = createAtom<HTMLElement | null>(null);

// The native shell owns focus and gestures, even when a sidebar narrows the renderer.
export const nativePaneIndex = createAtom<number | undefined>(undefined);

/** The layout while a divider is dragged in a native app, shown in place of the layout it started from */
export const resizedLayout = createAtom<{ from: PaneNode; layout: PaneNode } | undefined>(undefined);

// Native renderers wait for the host to report a hardware keyboard.
export const keyboardHints = createAtom(import.meta.env.VITE_DOGLOG_IOS_RENDERER !== '1');

export function useMobileLayout(): boolean {
	const mobile = useMediaQuery(mobileLayoutQuery);
	return !STUDIO_DESKTOP && mobile;
}

export function isMobileLayout(): boolean {
	return !STUDIO_DESKTOP && typeof window !== 'undefined' && window.matchMedia(mobileLayoutQuery).matches;
}

export function isMobileDevice(): boolean {
	return navigator.userAgent.includes('Android') || isIOSDevice();
}

export function isIOSDevice(): boolean {
	const ua = navigator.userAgent;
	// iPads can report themselves as Macs, but Macs don't have touchscreens
	return /iPhone|iPad|iPod/u.test(ua) || (ua.includes('Mac') && navigator.maxTouchPoints > 1);
}
