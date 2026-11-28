import { setEntryBrowserOpen } from '@/entries/editing';
import { useSwipeToOpen } from '@/hooks/use-swipe-to-open';
import { useMobileLayout } from '@/lib/mobile-layout';
import { requestSidebarToggle } from '@/sidebar/sidebar';

/** Opts a pane surface without a competing touch gesture into opening the phone drawers. */
export function usePaneSidebarSwipe(enabled = true) {
	const mobile = useMobileLayout();
	return useSwipeToOpen(
		mobile && enabled
			? (dx) => {
					if (dx > 0) {
						// The open drawer is modal, so a swipe can only start here when it's closed.
						requestSidebarToggle();
					} else {
						setEntryBrowserOpen(true);
					}
				}
			: undefined,
	);
}
