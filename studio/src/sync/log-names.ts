export type MatchType = 'practice' | 'qualification' | 'elimination';

/** A match run by the field (FMS) */
export interface Match {
	/** The event, if the field sent one, and the match, ex. `CAPH Q12` */
	label: string;
	type: MatchType;
}

/** What a log's file name says about it */
export interface LogName {
	/** When the log started, from the robot's clock once the Driver Station set it */
	date: Date;
	/** The event for a log from the field that wasn't recorded during a match */
	event?: string;
	/** The match the log is from, `undefined` for logs from outside a match */
	match: Match | undefined;
	/** The CAN bus a Phoenix 6 log is from */
	canBus?: 'roboRIO' | 'CANivore';
	/** Which part of a WPILib log split into several files for being too big, from 2 for the second file */
	part?: number;
}

// WPILib's DataLogManager, ex. `FRC_20260315_143000_CAPH_Q12.wpilog`
// The event name is empty when the field doesn't send one, ex. `FRC_20241110_165657__Q68.wpilog`.
// Match numbers can be 0, ex. practice matches on a practice field.
// Logs over 1.8 GB continue in numbered files, ex. `WPILIB_20270315_143000_CAPH_Q12.2.wpilog`.
const wpilibPattern =
	/^(?:FRC|WPILIB)_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(_.*_[PQE]\d+)?(?:\.(\d+))?\.wpilog(?:xz|(?: \(\d+\))?\.zst)?$/u;
// AdvantageKit's WPILOGWriter, ex. `akit_26-03-15_14-30-00_caph_q12.wpilog`, or `.wpilogxz` when compressed
const advantageKitPattern =
	/^akit_(\d{2})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})(_.+)?\.wpilog(?:xz|(?: \(\d+\))?\.zst)?$/u;
const advantageKitMatchPattern = /_[pqe]\d+$/u;
// REVLib StatusLogger, ex. REV_20270313_231204_CAPH_Q18.revlog
const revPattern = /^REV_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})(\d{2})(_.*_[PQE]\d+)?\.revlog$/u;
export const isRobotLog = (name: string) => /\.wpilog(?:xz|(?: \(\d+\))?\.zst)?$/iu.test(name);
export const isVendorLog = (name: string) => /\.(?:hoot|revlog)$/iu.test(name);

// Phoenix 6's signal logger, the CANivore's serial number or `rio` followed by when it started, ex. `rio_2026-11-06_18-39-11.hoot`
// Match logs start with the event and match, ex. `mttd_Q51_rio_2026-11-08_01-20-41.hoot`
const hootPattern = /^(?:((?:[^_]*_)?[PQE]\d+)_)?([^_]+)_(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})\.hoot$/u;
const matchTypes: Record<string, MatchType> = {
	P: 'practice',
	Q: 'qualification',
	E: 'elimination',
};

/**
 * Read the date, event, and match from a log's file name.
 * Returns `undefined` for other names, including logs that haven't been dated yet,
 * since they're renamed once the Driver Station connects.
 */
export function parseLogName(path: string): LogName | undefined {
	// Logs in storage that share a name are named by their paths
	const name = path.slice(path.lastIndexOf('/') + 1);
	const wpilib = wpilibPattern.exec(name);
	const advantageKit = wpilib ? undefined : advantageKitPattern.exec(name);
	const hoot = wpilib || advantageKit ? undefined : hootPattern.exec(name);
	// The date's parts, then what follows it, ex. `_CAPH_Q12`
	const groups =
		(wpilib ?? advantageKit ?? revPattern.exec(name))?.slice(1) ??
		(hoot && [...hoot.slice(3), hoot[1] === undefined ? undefined : `_${hoot[1]}`]);
	if (!groups) {
		return undefined;
	}
	// Running more than one CANivore is rare, so they aren't told apart by serial number
	const canBus = hoot && { canBus: hoot[2] === 'rio' ? ('roboRIO' as const) : ('CANivore' as const) };
	const segment = wpilib?.[8] !== undefined && { part: Number(wpilib[8]) };

	const part = (index: number) => Number(groups[index]);
	const [month, day, hour, minute, second] = [part(1), part(2), part(3), part(4), part(5)];
	// They all name logs with the robot's clock, which is UTC on a roboRIO
	const date = new Date(Date.UTC((advantageKit ? 2000 : 0) + part(0), month - 1, day, hour, minute, second));
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) {
		// Don't display invalid timestamps as normalized dates
		return undefined;
	}

	const suffix = groups[6];
	if (suffix === undefined) {
		return { date, match: undefined, ...canBus, ...segment };
	}
	if (advantageKit && !advantageKitMatchPattern.test(suffix)) {
		return { date, event: suffix.slice(1).toUpperCase(), match: undefined };
	}
	// Ex. `_CAPH_Q12`, `_caph_q12`, or `__Q68` without an event name
	const parts = suffix.split('_').filter(Boolean);
	const label = parts.join(' ').toUpperCase();
	// The last part is the match, ex. `Q12`
	return { date, match: { label, type: matchTypes[parts.at(-1)![0]!.toUpperCase()]! }, ...canBus, ...segment };
}

/** Read the same naming schemes from a known recording even after its parser is removed.
 * Keep robot sync strict: it uses parseLogName directly to decide which files it can delete.
 */
export function parseRunLogName(name: string): LogName | undefined {
	if (isRobotLog(name) || isVendorLog(name)) {
		return parseLogName(name);
	}
	const stem = name.replace(/(?:\.[\w+-]+)+$/u, '');
	return parseLogName(`${stem}.wpilog`) ?? parseLogName(`${stem}.revlog`) ?? parseLogName(`${stem}.hoot`);
}

/** Order logs that started at the same time by name, with the parts of a split log in order */
export const compareLogNames = (a: string, b: string): number =>
	(parseLogName(a)?.part ?? 1) - (parseLogName(b)?.part ?? 1) || a.localeCompare(b);

// Where logs keep the Driver Station's match info: NetworkTables' FMSInfo when NT is logged, or AdvantageKit's inputs,
// then Systemcore's own when robot code had none, ex. in a live session's recording
const matchInfoPrefixes = ['/FMSInfo/', '/DriverStation/', '/Systemcore/Netcomm/Control/MatchInfo/', '/DS:matchInfo/'];
// The Driver Station's match type numbers, 0 is outside of matches
const matchTypeNumbers: Record<number, { type: MatchType; letter: string }> = {
	1: { type: 'practice', letter: 'P' },
	2: { type: 'qualification', letter: 'Q' },
	3: { type: 'elimination', letter: 'E' },
};

/** Read the match a log is from out of its Driver Station data, which is still right after the log is renamed */
/** The part of an entry `readLogMatch()` reads, so Cloud can read log names without Studio's data store */
type MatchInfoEntry = { readonly samples: { valueAt(time: number): unknown } };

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
