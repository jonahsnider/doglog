import * as z from 'zod';
import type { MenuEntry } from '@/components/app-context-menu';
import { createPersistedAtom } from '@/lib/persisted-store';

/** Where an entry or group is shown in the entry browser. `active` lists the edited widget's entries again, see `ActiveSection`. */
export type EntrySection = 'active' | 'pinned' | 'main' | 'hidden';

export type EntryPlacements = Readonly<Record<string, 'pinned' | 'hidden' | 'main'>>;

/** Placement overrides apply across sources since logs from the same robot share names. */
export const entryPlacementsStore = createPersistedAtom<EntryPlacements>(
	'entry-placements',
	z.record(z.string(), z.enum(['pinned', 'hidden', 'main'])),
	{},
);

// Move a dot-prefixed group as a unit, including any dot-prefixed children.
function defaultPlacement(path: string) {
	return path.indexOf('/.') === path.lastIndexOf('/') ? 'hidden' : 'main';
}

export function entryPlacement(path: string, placements: EntryPlacements) {
	return placements[path] ?? defaultPlacement(path);
}

/** Pin, hide, or restore an entry or group, `main` restores it */
export function moveToSection(path: string, section: Exclude<EntrySection, 'active'>): void {
	entryPlacementsStore.set(({ [path]: _previous, ...others }) =>
		section === defaultPlacement(path) ? others : { ...others, [path]: section },
	);
}

/**
 * Pin and hide actions for a row in `section`. Entries and groups in a pinned or hidden group are moved with it,
 * so they can only be moved to the other section.
 */
export function sectionMenuItems(path: string, section: EntrySection): MenuEntry[] {
	const placement = entryPlacement(path, entryPlacementsStore.get());
	const items: MenuEntry[] = [];
	if (placement === 'pinned') {
		items.push({ label: 'Unpin', accessKey: 'P', onSelect: () => moveToSection(path, 'main') });
	} else if (section !== 'pinned') {
		items.push({ label: 'Pin', accessKey: 'P', onSelect: () => moveToSection(path, 'pinned') });
	}
	if (placement === 'hidden') {
		items.push({ label: 'Unhide', accessKey: 'H', onSelect: () => moveToSection(path, 'main') });
	} else if (section !== 'hidden') {
		items.push({ label: 'Hide', accessKey: 'H', onSelect: () => moveToSection(path, 'hidden') });
	}
	return items;
}
