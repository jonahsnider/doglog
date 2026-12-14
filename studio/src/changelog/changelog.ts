import { useSelector } from '@tanstack/react-store';
import * as z from 'zod';
import { createPersistedAtom } from '@/lib/persisted-store';

/** The newest product update, shown in the sidebar. Increment `id` when changing it so it's shown again. */
const update = {
	id: 15,
	title: 'HOOT parsing up to 8× faster',
	description:
		'Our 145 MB test log went from 33 seconds to 4. Live tables update faster, too. You can now reopen recent logs and runs, rename Phoenix devices, share Cloud dashboards through linked robots, and run Studio on Systemcore.',
};

/** ID of the update the user dismissed. New users start caught up, so they only see updates made after they started. */
const seenStore = createPersistedAtom('changelog-seen', z.int(), update.id);

export function useUnseenUpdate(): typeof update | undefined {
	return useSelector(seenStore) < update.id ? update : undefined;
}

export function dismissUpdate(): void {
	seenStore.set(update.id);
}
