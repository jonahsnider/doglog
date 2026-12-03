// Links to runs in Cloud and files in the team's storage, see the log-storage spec's link to a run and link to a file or
// folder
import type { MenuEntry } from '@/components/app-context-menu';
import { logLinkPathname, runLinkPathname } from '@/link-previews/log-link-preview';
import { copyStudioLink } from '@/lib/studio-links';
import { missingFiles } from '@/storage/runs';
import { savableLogs, saveRuns } from '@/storage/save-runs';
import type { Run } from '@/sync/runs';

/** Copy the link to a folder or file in storage, relative to its root folder */
export function copyLogLink(path: string): Promise<void> {
	return copyStudioLink(logLinkPathname(path), 'Copied link', 'Couldn’t copy link');
}

const pad = (n: number) => String(n).padStart(2, '0');

/** What a run's link ends with, its match or start time, ex. `CAPH-Q18` or `2027-03-13_14-02-04` */
function runLinkLabel(run: Run): string {
	if (run.match !== undefined) {
		return run.match.replaceAll(' ', '-');
	}
	const date = new Date(run.start);
	return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(
		date.getMinutes(),
	)}-${pad(date.getSeconds())}`;
}

/**
 * A run's actions, for its menu and context menu. Only runs in Cloud have a link teammates can open, a run whose logs
 * are only on this computer doesn't. Runs with logs only in storage offer to save them, and runs with missing files offer
 * to remove them from Cloud.
 */
export function runMenu(run: Run, onRemoveMissing?: (runs: Run[]) => void): MenuEntry[] {
	const entries: MenuEntry[] = [];
	if (run.id !== undefined) {
		const pathname = runLinkPathname(run.id, runLinkLabel(run));
		entries.push({
			label: 'Copy link',
			onSelect: () => void copyStudioLink(pathname, 'Copied link', 'Couldn’t copy link'),
		});
	}
	if (savableLogs(run).length > 0) {
		entries.push({
			label: STUDIO_DESKTOP ? 'Save to this computer' : 'Download logs',
			onSelect: () => void saveRuns([run]),
		});
	}
	if (onRemoveMissing && missingFiles(run).length > 0) {
		entries.push({ label: 'Remove missing files from Cloud…', onSelect: () => onRemoveMissing([run]) });
	}
	return entries;
}
