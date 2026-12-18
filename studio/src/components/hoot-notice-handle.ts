import { createAtom } from '@tanstack/store';
import { hootNotice } from '@/data/hoot';

export const hootNoticeOpen = createAtom(false);

export function showHootNotice(onError?: (message: string) => void) {
	hootNoticeOpen.set(true);
	onError?.(hootNotice.description);
}
