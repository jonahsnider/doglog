import { watchAddress } from '@/simulator/target';
import { readLogMatch } from '@/data/log-match';
import { watchedProject } from '@/data/simulator-history';
import { sessionName } from '@/simulator/session';
import { remoteName } from '@/relay/state';
import { getLogEntry, type LiveSource, type Source } from '@/data/source';
import { dateTimeFormat, matchLabel, matchTypeLabels } from '@/sync/format';
import { isVendorLog, parseLogName, logFileExtension } from '@doglog/logs/names';

const statusLabels: Record<Source['status'], string> = {
	loading: 'Loading…',
	loaded: 'Log file',
	connecting: 'Connecting…',
	connected: 'Connected',
	'no-robot-code': 'No robot code',
	reconnecting: 'Reconnecting…',
	disconnected: 'Disconnected',
};

/** The two lines shown in the source control and switcher, plus the match type for a formatted log. */
export function sourceLabels(source: Source | undefined) {
	if (source === undefined) {
		return { name: 'No data source', detail: 'Open a log or connect' };
	}
	if (source.type === 'live') {
		const remote = remoteName(source.host);
		if (remote !== undefined) {
			return { name: remote, detail: `${statusLabels[source.status]} (Relay)` };
		}
		const session = sessionName(source.host);
		if (session !== undefined) {
			return { name: session, detail: `Simulator (${statusLabels[source.status].toLowerCase()})` };
		}
		const name = STUDIO_SYSTEMCORE
			? 'Systemcore'
			: (watchAddress(source.host) ?? source.host).replace(/^wss?:\/\//u, '');
		return { name, detail: statusLabels[source.status] };
	}
	const parsed = parseLogName(source.fileName);
	if (source.status === 'loading') {
		// Named like it will be once it's loaded, apart from Driver Station data it doesn't have yet
		const name =
			parsed &&
			(matchLabel(parsed.match?.label, parsed.date.getTime()) ?? parsed.event ?? dateTimeFormat.format(parsed.date));
		return { name: name ?? source.fileName, detail: statusLabels.loading };
	}
	// Driver Station data takes precedence over the name, which may have been edited.
	const match = readLogMatch((name) => getLogEntry(name, source.id)) ?? parsed?.match;
	if (parsed === undefined) {
		const systemTime = getLogEntry('/systemTime', source.id)?.samples.valueAt(Infinity);
		const label = matchLabel(match?.label, typeof systemTime === 'number' ? systemTime / 1000 : undefined);
		return {
			name: source.fileName,
			detail: label === undefined ? statusLabels.loaded : `Log file for ${label}`,
		};
	}
	const date = dateTimeFormat.format(parsed.date);
	const label = matchLabel(match?.label, parsed.date.getTime()) ?? parsed.event;
	let detail = label === undefined ? statusLabels.loaded : date;
	if (isVendorLog(source.fileName)) {
		// Ex. `roboRIO HOOT`, or `CANivore HOOT  Nov 8, 2026, 1:20 AM` for a match
		// The bus goes first since it's what tells a match's logs apart, and the date may not fit
		const vendor = parsed.canBus === undefined ? 'REV log' : `${parsed.canBus} HOOT`;
		detail = label === undefined ? vendor : `${vendor}\u2003${date}`;
	}
	if (parsed.part !== undefined) {
		// Ex. `Part 2  Mar 15, 2027, 2:30 PM` for the second file of a split match log
		detail = label === undefined ? `Part ${parsed.part}` : `Part ${parsed.part}\u2003${detail}`;
	}
	return { name: label ?? date, detail, matchType: match?.type };
}

/** A short name to tell sources apart in legends, ex. `Q12` or `Live` */
export function shortSourceLabel(source: Source): string {
	if (source.type === 'live') {
		return 'Live';
	}
	const { name, matchType } = sourceLabels(source);
	if (matchType !== undefined) {
		// The match without its event, ex. `Q12` for `CAPH Q12`
		return name.split(' ').at(-1)!;
	}
	return name.replace(logFileExtension, '');
}

/** The live session's color for its state, for its icon and the dot on the log's */
export const liveColors: Record<LiveSource['status'], string> = {
	connecting: 'var(--color-icon-secondary)',
	connected: 'var(--color-icon-success)',
	'no-robot-code': 'var(--color-icon-warning)',
	reconnecting: 'var(--color-icon-error)',
	disconnected: 'var(--color-icon-secondary)',
};

/**
 * The row's tooltip: its labels when the sidebar is collapsed, its match type, a log's whole file name, which its name
 * may be cut off from, and whether it's hidden
 */
export function rowDescription(source: Source, collapsed: boolean, hidden: boolean): string {
	const { name, detail, matchType } = sourceLabels(source);
	const path = source.type === 'log' ? source.fileName : watchedProject(source.host);
	return [
		collapsed ? `${name}: ${detail}` : undefined,
		matchType && matchTypeLabels[matchType],
		path,
		hidden ? 'Hidden' : undefined,
	]
		.filter(Boolean)
		.join('\n');
}
