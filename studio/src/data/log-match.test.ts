import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { expect, test } from 'vite-plus/test';
import type { Entry } from '@/data/data-store';
import { createSamples, findEntry, type Value } from '@/data/samples';
import { readLogMatch } from './log-match';

function samplesOf(type: string, value: Value) {
	const samples = createSamples(getEntryKind(type));
	samples.push(0, value);
	return samples;
}

/** Look up entries with one latest value each like the app does, ex. `{ '/NT:/FMSInfo/MatchNumber': ['int64', 12] }` */
function entries(values: Record<string, [type: string, value: Value]>) {
	const map = new Map<string, Entry>(
		Object.entries(values).map(([name, [type, value]]) => [
			name,
			{ name, type, kind: getEntryKind(type), samples: samplesOf(type, value), metadata: {} },
		]),
	);
	return (name: string): Entry | undefined => findEntry(map, name);
}

test('Match from Driver Station data', () => {
	expect(
		readLogMatch(
			entries({
				'/NT:/FMSInfo/EventName': ['string', 'caph'],
				'/NT:/FMSInfo/MatchType': ['int64', 2],
				'/NT:/FMSInfo/MatchNumber': ['int64', 12],
			}),
		),
	).toEqual({ label: 'CAPH Q12', type: 'qualification' });
	// AdvantageKit, without an event name
	expect(
		readLogMatch(
			entries({
				'/DriverStation/EventName': ['string', ''],
				'/DriverStation/MatchType': ['int64', 3],
				'/DriverStation/MatchNumber': ['int64', 4],
			}),
		),
	).toEqual({ label: 'E4', type: 'elimination' });
	// Outside of a match
	expect(
		readLogMatch(entries({ '/NT:/FMSInfo/MatchType': ['int64', 0], '/NT:/FMSInfo/MatchNumber': ['int64', 0] })),
	).toBeUndefined();
	expect(readLogMatch(entries({}))).toBeUndefined();
});
