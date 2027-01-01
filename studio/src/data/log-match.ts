import type { Match, MatchType } from '@doglog/logs/names';
// Where logs keep the Driver Station's match info: NetworkTables' FMSInfo when NT is logged, or AdvantageKit's inputs,
// then Systemcore's own when robot code had none, ex. in a live session's recording
const matchInfoPrefixes = ['/FMSInfo/', '/DriverStation/', '/Systemcore/Netcomm/Control/MatchInfo/', '/DS:matchInfo/'];
// The Driver Station's match type numbers, 0 is outside of matches
const matchTypeNumbers: Record<number, { type: MatchType; letter: string }> = {
	1: { type: 'practice', letter: 'P' },
	2: { type: 'qualification', letter: 'Q' },
	3: { type: 'elimination', letter: 'E' },
};

type MatchInfoEntry = { readonly samples: { valueAt(time: number): unknown } };

/** Driver Station data identifies the match even after the log is renamed. */
export function readLogMatch(getEntry: (name: string) => MatchInfoEntry | undefined): Match | undefined {
	for (const prefix of matchInfoPrefixes) {
		const latest = (name: string) => {
			const field = prefix === '/DS:matchInfo/' ? name[0]!.toLowerCase() + name.slice(1) : name;
			return getEntry(prefix + field)?.samples.valueAt(Infinity);
		};
		const matchType = matchTypeNumbers[Number(latest('MatchType'))];
		const number = latest('MatchNumber');
		if (matchType === undefined || typeof number !== 'number' || number < 0) {
			continue;
		}
		const event = latest('EventName');
		const label = [typeof event === 'string' ? event : '', `${matchType.letter}${number}`].filter(Boolean).join(' ');
		return { label: label.toUpperCase(), type: matchType.type };
	}
	return undefined;
}
