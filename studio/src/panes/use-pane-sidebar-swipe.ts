import { useDrawerSwipeArea } from '@/hooks/use-drawer-swipe';
import { useMobileLayout } from '@/lib/mobile-layout';

/** Opts a pane surface without a competing touch gesture into opening the phone drawers. */
export function usePaneSidebarSwipe(enabled = true) {
	const mobile = useMobileLayout();
	return useDrawerSwipeArea(mobile && enabled && import.meta.env.VITE_DOGLOG_IOS_RENDERER !== '1' ? 'both' : undefined);
}
