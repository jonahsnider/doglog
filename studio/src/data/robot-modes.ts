// Kept separate from `@/timeline/events` so workers can read robot modes too.
import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { findEntry } from '@/data/samples';
import type { ParsedLog } from '@/data/parse-log';
import { recordedGaps } from '@/data/read-recording';
import type { Entry, TimeRange } from '@/data/data-store';
import {
	controlBits,
	controlDataName,
	controlWordEntries,
	controlWordModes,
	driverStationEntries,
	systemcoreControlDataName,
} from '@/data/driver-station';

export type RobotMode = 'disabled' | 'enabled' | 'auto' | 'teleop' | 'test' | 'estop';

export function isEnabledMode(mode: RobotMode): boolean {
	return mode !== 'disabled' && mode !== 'estop';
}

/** A span of time the robot stayed in one mode. Times in µs. */
export type ModePeriod = { readonly mode: RobotMode; readonly start: number; readonly end: number };

function modeOf(enabled: unknown, autonomous: unknown, test: unknown, estop: unknown): RobotMode {
	if (estop === true) {
		return 'estop';
	}
	if (enabled !== true) {
		return 'disabled';
	}
	if (test === true) {
		return 'test';
	}
	return autonomous === true ? 'auto' : 'teleop';
}

/** Reads the robot's mode at any time from some entries, which change when the mode can */
type ModeReader = { readonly entries: readonly Entry[]; readonly modeAt: (time: number) => RobotMode };

function toPeriods(
	{ entries, modeAt }: ModeReader,
	range: TimeRange,
	/** Other times the mode can change */
	extraTimes: readonly number[] = [],
): readonly ModePeriod[] {
	const changeTimes = new Set<number>(extraTimes.filter((time) => time >= range.start && time < range.end));
	for (const { samples } of entries) {
		for (let i = 0; i < samples.length; i++) {
			if (i === 0 || samples.value(i) !== samples.value(i - 1)) {
				changeTimes.add(samples.timestamps[i]!);
			}
		}
	}
	const times = [...changeTimes];
	times.sort((a, b) => a - b);

	const periods: { mode: RobotMode; start: number; end: number }[] = [];
	for (const time of times) {
		const mode = modeAt(time);
		const last = periods.at(-1);
		if (last?.mode === mode) {
			continue;
		}
		if (last) {
			last.end = time;
		}
		periods.push({ mode, start: time, end: range.end });
	}
	return periods;
}

/** The robot's mode from robot code's Driver Station data, the first kind the source has */
function robotCodeModes(find: (name: string) => Entry | undefined): ModeReader | undefined {
	for (const [enabledName, autoName, testName, estopName, modeName] of driverStationEntries) {
		const [enabled, autonomous, test, estop] = [enabledName, autoName, testName, estopName].map((name) => {
			const entry = find(name);
			return entry?.kind === 'boolean' && entry.samples.length > 0 ? entry : undefined;
		});
		const flags = [enabled, autonomous, test, estop].filter((entry) => entry !== undefined);
		if (flags.length === 0) {
			continue;
		}
		const mode = modeName === undefined ? undefined : find(modeName);
		const robotMode = mode?.kind === 'string' ? mode : undefined;
		return {
			entries: robotMode ? [...flags, robotMode] : flags,
			modeAt: (time) => {
				// The 2027 Driver Station logs a mode name instead of separate auto and test flags.
				const selected = robotMode?.samples.valueAt(time);
				return modeOf(
					enabled?.samples.valueAt(time),
					selected === undefined ? autonomous?.samples.valueAt(time) : selected === 'AUTONOMOUS',
					selected === undefined ? test?.samples.valueAt(time) : selected === 'UTILITY',
					estop?.samples.valueAt(time),
				);
			},
		};
	}

	const controlWord = controlWordEntries
		.map((name) => find(name))
		.find((entry) => entry?.type === 'struct:ControlWord' && entry.samples.length > 0);
	if (controlWord) {
		return {
			entries: [controlWord],
			modeAt: (time) => {
				const value = controlWord.samples.valueAt(time);
				const word = typeof value === 'object' && !Array.isArray(value) ? value : undefined;
				const robotMode = Number(word?.['robotMode']);
				return modeOf(
					word?.['enabled'],
					robotMode === controlWordModes.autonomous,
					robotMode === controlWordModes.utility,
					word?.['eStop'],
				);
			},
		};
	}

	const controlData = find(controlDataName);
	if (controlData?.kind === 'number') {
		return {
			entries: [controlData],
			modeAt: (time) => {
				const bits = Number(controlData.samples.valueAt(time));
				return modeOf(
					(bits & controlBits.enabled) !== 0,
					(bits & controlBits.autonomous) !== 0,
					(bits & controlBits.test) !== 0,
					(bits & controlBits.estop) !== 0,
				);
			},
		};
	}

	return undefined;
}

/** The robot's mode from Systemcore's own control data, see `systemcoreControlDataName` */
function systemcoreModes(find: (name: string) => Entry | undefined): ModeReader | undefined {
	const controlData = find(systemcoreControlDataName);
	if (controlData === undefined || controlData.samples.length === 0) {
		return undefined;
	}
	return {
		entries: [controlData],
		modeAt: (time) => {
			const value = controlData.samples.valueAt(time);
			const word = typeof value === 'object' && !Array.isArray(value) ? value?.['control_word'] : undefined;
			// A 64-bit integer is a bigint
			const bits = typeof word === 'bigint' || typeof word === 'number' ? Number(word) : 0;
			const robotMode = (bits >> 1) & 0b11;
			return modeOf((bits & 0b1) !== 0, robotMode === 1, robotMode === 3, (bits & 0b1000) !== 0);
		},
	};
}

function vendorModes(find: (name: string) => Entry | undefined): ModeReader | undefined {
	const revEnabled = find('/DS:controlWord/enabled');
	const revMode = find('/DS:controlWord/robotMode');
	if (revEnabled?.kind === 'boolean' && revEnabled.samples.length > 0) {
		return {
			entries: revMode?.kind === 'string' ? [revEnabled, revMode] : [revEnabled],
			modeAt: (time) => {
				if (revMode?.kind !== 'string') {
					return revEnabled.samples.valueAt(time) === true ? 'enabled' : 'disabled';
				}
				const mode = revMode.samples.valueAt(time);
				return modeOf(revEnabled.samples.valueAt(time), mode === 'autonomous', mode === 'utility', false);
			},
		};
	}
	const mode = find('/RobotMode');
	const enabled = find('/RobotEnable');
	const entries = [
		mode?.kind === 'string' && mode.samples.length > 0 ? mode : undefined,
		enabled?.kind === 'boolean' && enabled.samples.length > 0 ? enabled : undefined,
	].filter((entry) => entry !== undefined);
	if (entries.length === 0) {
		return undefined;
	}
	return {
		entries,
		modeAt: (time) => {
			switch (mode?.samples.valueAt(time)) {
				case 'Autonomous':
					return 'auto';
				case 'Teleop':
					return 'teleop';
				case 'Test':
					return 'test';
				case 'Disabled':
					return 'disabled';
				default:
					return enabled?.samples.valueAt(time) === true ? 'enabled' : 'disabled';
			}
		},
	};
}

/**
 * The robot's mode over time, from Driver Station data or vendor signals.
 * Robot code's is used, except while it wasn't connected (`disconnected`), when Systemcore's own is if the source has it.
 */
export function readModePeriods(
	range: TimeRange,
	find: (name: string) => Entry | undefined,
	disconnected: readonly TimeRange[] = [],
): readonly ModePeriod[] {
	const robotCode = robotCodeModes(find);
	const systemcore = systemcoreModes(find);
	if (robotCode === undefined || systemcore === undefined) {
		const reader = robotCode ?? systemcore ?? vendorModes(find);
		return reader === undefined ? [] : toPeriods(reader, range);
	}
	const isDisconnected = (time: number) => disconnected.some((gap) => gap.start <= time && time < gap.end);
	return toPeriods(
		{
			entries: [...robotCode.entries, ...systemcore.entries],
			modeAt: (time) => (isDisconnected(time) ? systemcore : robotCode).modeAt(time),
		},
		range,
		disconnected.flatMap((gap) => [gap.start, gap.end]),
	);
}

/** Read modes in a worker before the log has been turned into a DataSet. */
export function parsedModePeriods({ start, end, entries, recording }: ParsedLog): readonly ModePeriod[] {
	if (start === undefined || end === undefined) {
		return [];
	}
	return readModePeriods(
		{ start, end },
		(name) => {
			const entry = findEntry(entries, name);
			return entry && { ...entry, name, kind: getEntryKind(entry.type), metadata: {} };
		},
		recording && recordedGaps(recording, end),
	);
}
