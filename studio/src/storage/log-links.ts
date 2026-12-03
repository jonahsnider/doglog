// Links to runs and files in the team's storage, see the log-storage spec's link to a run or file
import type { MenuEntry } from '@/components/app-context-menu';
import { logLinkPathname } from '@/link-previews/log-link-preview';
import { copyStudioLink } from '@/lib/studio-links';
import type { Run } from '@/sync/runs';

/** Copy the link to a folder or file in storage, relative to its root folder */
export function copyLogLink(path: string): Promise<void> {
	return copyStudioLink(logLinkPathname(path), 'Copied link', 'Couldn’t copy link');
}

/**
 * A run's actions, for its menu and context menu. Only runs in storage have a link teammates can open, a run's logs
 * that are only on this computer don't. Videos that aren't linked to a log are always in storage.
 */
export function runMenu(run: Run, hasStorage: boolean): MenuEntry[] {
	const inStorage = run.logs.length === 0 || run.logs.some((log) => log.stored !== undefined);
	return hasStorage && inStorage ? [{ label: 'Copy link', onSelect: () => void copyLogLink(run.folder) }] : [];
}
