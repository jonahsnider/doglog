// Links to runs in Cloud, ex. `/runs/<id>/CAPH-Q18`, and to files in the team's storage, ex. `/logs/2027/CAPH/Q18`, see
// the log-storage spec's link to a run and link to a file or folder, and the link-previews spec's log link preview.
// Shared with Cloud and Studio's Worker, so it only uses the path.

const prefix = '/logs/';
const runPrefix = '/runs/';
const runIdPattern = /^[0-9a-z]{20,64}$/u;
const datePattern = /^(\d{4})-(\d{2})-(\d{2})$/u;
const timePattern = /^(\d{2})-(\d{2})-(\d{2})$/u;
// Times in folder names are already in the uploader's time zone, so they're formatted as UTC to show them as written
const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' });
const dateTimeFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

/** The link's path on Studio's site for a folder or file in storage, relative to its root folder */
export function logLinkPathname(path: string): string {
	return (
		prefix +
		path
			.split('/')
			.map((part) => encodeURIComponent(part))
			.join('/')
	);
}

/** The folder or file in storage a link's path points to, `undefined` for other paths */
export function logLinkTarget(pathname: string): string | undefined {
	if (!pathname.startsWith(prefix)) {
		return undefined;
	}
	try {
		const parts = pathname
			.slice(prefix.length)
			.split('/')
			.filter((part) => part !== '')
			.map((part) => decodeURIComponent(part));
		return parts.length === 0 || parts.some((part) => part === '.' || part === '..') ? undefined : parts.join('/');
	} catch {
		// Not valid percent-encoding
		return undefined;
	}
}

/** The link's path on Studio's site for a run, with its match or start time so its preview can show it */
export function runLinkPathname(id: string, label: string): string {
	return `${runPrefix}${id}/${encodeURIComponent(label)}`;
}

/** The run a link's path points to, `undefined` for other paths */
export function runLinkTarget(pathname: string): { id: string; label: string } | undefined {
	if (!pathname.startsWith(runPrefix)) {
		return undefined;
	}
	const [id = '', label = ''] = pathname.slice(runPrefix.length).split('/');
	try {
		return runIdPattern.test(id) ? { id, label: decodeURIComponent(label) } : undefined;
	} catch {
		return undefined;
	}
}

/** A run's preview, from the end of its link, ex. `CAPH-Q18` is CAPH Q18 and `2027-03-13_14-02-04` its time */
export function runLinkPreview(label: string): { label: string; title: string } {
	const [date = '', time] = label.split('_');
	const title =
		time !== undefined && datePattern.test(date) && timePattern.test(time)
			? folderTitle([date.slice(0, 4), date, time])
			: label.replaceAll('-', ' ');
	return { label: 'Shared run', title: title.trim() === '' ? 'Run' : title };
}

/** What a folder in the storage's folder layout holds, ex. `CAPH Q18` for `2027/CAPH/Q18` */
function folderTitle(parts: readonly string[]): string {
	const [season, event, run] = parts;
	if (parts.length === 3 && /^\d{4}$/u.test(season!)) {
		if (/^[PQE]\d+$/u.test(run!)) {
			return `${event} ${run}`;
		}
		const date = datePattern.exec(event!);
		const time = timePattern.exec(run!);
		if (date && (time || run === 'Unsorted')) {
			const [year, month, day] = date.slice(1).map(Number);
			const [hour = 0, minute = 0, second = 0] = time?.slice(1).map(Number) ?? [];
			return (time ? dateTimeFormat : dateFormat).format(Date.UTC(year!, month! - 1, day, hour, minute, second));
		}
	}
	return parts.at(-1) ?? '';
}

/**
 * What a link's preview shows: the run for a run's folder, the file's name under its run for a file, and otherwise the
 * folder's name under the folders it's in, with a label saying which it is
 */
export function logLinkPreview(path: string): { label: string; title: string; detail?: string } {
	const parts = path.split('/');
	const name = parts.at(-1)!;
	const parent = parts.slice(0, -1);
	const isFile = /\.\w+$/u.test(name);
	if (isFile && parent.length > 0) {
		return { label: 'Shared file', title: folderTitle(parent), detail: name };
	}
	const title = folderTitle(parts);
	if (isFile || parent.length === 0) {
		return { label: isFile ? 'Shared file' : 'Shared folder', title };
	}
	if (title !== name) {
		return { label: 'Shared run', title };
	}
	return { label: 'Shared folder', title, detail: parent.join(' / ') };
}
