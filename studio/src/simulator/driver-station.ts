// What the simulator controls tell WPILib's simulation WebSocket server's Driver Station, and what it reports back, for
// WPILib 2026 and 2027, see the simulator-controls spec
import * as z from 'zod';
import { practiceAt, type PracticePhase } from '@/simulator/practice';
import type { Station } from '@/simulator/settings';
import type { MatchTimings } from '@/widgets/field/seasons/season';

export type SimulatorVersion = 2026 | 2027;

/** Modes the card offers. `practice` is called Match Mode in 2027, `test` is 2027's Utility. */
export type Mode = 'teleop' | 'auto' | 'practice' | 'test';

export const modes: Readonly<Record<SimulatorVersion, readonly Mode[]>> = {
	2026: ['teleop', 'auto', 'practice', 'test'],
	2027: ['auto', 'teleop', 'test', 'practice'],
};

export const modeLabels: Readonly<Record<SimulatorVersion, Readonly<Record<Mode, string>>>> = {
	2026: { teleop: 'Teleop', auto: 'Auto', practice: 'Practice', test: 'Test' },
	2027: { teleop: 'Teleop', auto: 'Auto', practice: 'Match', test: 'Utility' },
};

/** A robot mode in WPILib 2027's numbering */
const robotModes = { auto: 1, teleop: 2, test: 3 } as const;

/** One of a WPILib 2027 robot's OpModes */
type OpMode = { readonly id: string; readonly name: string; readonly mode: Exclude<Mode, 'practice'> };

/** What the user asked for */
export type Requested = {
	readonly enabled: boolean;
	readonly mode: Mode;
	/** When the practice match started, in ms, while one runs */
	readonly practiceStart: number | undefined;
	readonly station: Station;
	readonly gameData: string;
	/** The OpMode ID for each mode, 2027 only */
	readonly opModes: Partial<Readonly<Record<Exclude<Mode, 'practice'>, string>>>;
};

/** What the robot does right now: a practice match runs in auto or teleop, disabled between them */
export type Running = {
	readonly enabled: boolean;
	readonly mode: Exclude<Mode, 'practice'>;
	readonly phase: PracticePhase | undefined;
	/** Seconds left in the practice match's phase, -1 outside one, like the Driver Station */
	readonly matchTime: number;
};

export function running(requested: Requested, timings: MatchTimings, now: number): Running {
	if (requested.mode !== 'practice') {
		return { enabled: requested.enabled, mode: requested.mode, phase: undefined, matchTime: -1 };
	}
	if (!requested.enabled || requested.practiceStart === undefined) {
		return { enabled: false, mode: 'auto', phase: undefined, matchTime: -1 };
	}
	const { phase, left } = practiceAt(timings, (now - requested.practiceStart) / 1000);
	return {
		enabled: phase === 'auto' || phase === 'teleop',
		mode: phase === 'teleop' || phase === 'done' ? 'teleop' : 'auto',
		phase,
		matchTime: phase === 'done' ? -1 : left,
	};
}

/** The Driver Station fields to send, ending with `>new_data`, which is when robot code sees them */
export function driverStationData(
	version: SimulatorVersion,
	robot: Running,
	{ station, gameData, opModes }: Requested,
): Record<string, unknown> {
	const mode =
		version === 2027
			? { '>robotMode': robotModes[robot.mode], '>opMode': opModes[robot.mode] ?? '' }
			: { '>autonomous': robot.mode === 'auto', '>test': robot.mode === 'test' };
	return {
		'>enabled': robot.enabled,
		...mode,
		'>estop': false,
		'>fms': false,
		'>ds': true,
		'>station': station,
		'>match_time': robot.matchTime,
		'>game_data': gameData,
		'>new_data': true,
	};
}

/** The robot's state as the simulator reports it */
export type Reported = {
	readonly version: SimulatorVersion | undefined;
	readonly enabled: boolean;
	readonly mode: Exclude<Mode, 'practice'>;
	readonly opMode: string;
	readonly opModes: readonly OpMode[];
};

export const unknownReport: Reported = { version: undefined, enabled: false, mode: 'teleop', opMode: '', opModes: [] };

const opModeSchema = z.object({ id: z.string(), name: z.string(), robotMode: z.number() });

const modeByNumber: Readonly<Record<number, Exclude<Mode, 'practice'>>> = { 1: 'auto', 2: 'teleop', 3: 'test' };

/**
 * Update `reported` with one of the server's Driver Station messages. WPILib 2027 reports its robot mode with the legacy
 * flags in the same message, 2026 only has the flags.
 */
export function readReport(reported: Reported, data: Record<string, unknown>): Reported {
	let next = reported;
	if (typeof data['>enabled'] === 'boolean') {
		next = { ...next, enabled: data['>enabled'] };
	}
	if (typeof data['>robotMode'] === 'number') {
		next = { ...next, version: 2027, mode: modeByNumber[data['>robotMode']] ?? 'teleop' };
	} else if (typeof data['>autonomous'] === 'boolean' || typeof data['>test'] === 'boolean') {
		// Each flag arrives alone, so the other one's last value is kept
		const auto = typeof data['>autonomous'] === 'boolean' ? data['>autonomous'] : next.mode === 'auto';
		const test = typeof data['>test'] === 'boolean' ? data['>test'] : next.mode === 'test';
		next = { ...next, version: next.version ?? 2026, mode: auto ? 'auto' : test ? 'test' : 'teleop' };
	}
	if (typeof data['>opMode'] === 'string') {
		next = { ...next, version: 2027, opMode: data['>opMode'] === '0' ? '' : data['>opMode'] };
	}
	if (Array.isArray(data['<opModes'])) {
		next = {
			...next,
			version: 2027,
			opModes: data['<opModes'].flatMap((option: unknown) => {
				const parsed = opModeSchema.safeParse(option);
				const mode = parsed.success ? modeByNumber[parsed.data.robotMode] : undefined;
				return parsed.success && mode !== undefined ? [{ id: parsed.data.id, name: parsed.data.name, mode }] : [];
			}),
		};
	}
	return next;
}

/**
 * `connecting` until the simulator reports its state, `taken` when another client has the server, `unavailable` when
 * nothing answers, and `off` while the live session isn't connected to the simulator
 */
export type ControlStatus = 'off' | 'connecting' | 'connected' | 'taken' | 'unavailable' | 'disconnected';

export type SimulatorView = {
	readonly status: ControlStatus;
	readonly version: SimulatorVersion;
	/** The mode and enabled state the user picked */
	readonly mode: Mode;
	readonly enabled: boolean;
	/** What the robot is doing, with the practice match's time left in whole seconds */
	readonly robot: Running;
	readonly opModes: readonly OpMode[];
	/** Names of plugged in gamepads */
	readonly gamepads: readonly string[];
};
