import { matchTypes, parseRunLogName } from './names.ts';

/** Explicit run details win over what can be inferred from its recordings. */
export function runMetadata(
	details: { start?: string; match?: string; event?: string; duration?: number },
	names: readonly string[],
) {
	const parsed = names.flatMap((name) => parseRunLogName(name) ?? []);
	const label = parsed.find((log) => log.match)?.match?.label;
	const match = details.match ?? label?.split(' ').at(-1);
	const event = details.event ?? (label?.split(' ').slice(0, -1).join(' ') || parsed.find((log) => log.event)?.event);
	const kind = (match ? matchTypes[match[0]!.toUpperCase()] : undefined) ?? 'other';
	const start =
		details.start ??
		(parsed.length ? new Date(Math.min(...parsed.map((log) => log.date.getTime()))).toISOString() : undefined);
	// Older parsers read negative timestamps as unsigned 64-bit microseconds.
	const duration =
		details.duration !== undefined && details.duration < 2 ** 63 / 1_000_000 ? details.duration : undefined;
	return { match, event, kind, start, duration } as const;
}
