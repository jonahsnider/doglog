// Reads back what Studio wrote to a live session's recording, see `@/data/recorder`
import { hiddenEntries, type RecordingClock, recordingPrefix } from '@/data/recorder';
import type { Samples } from '@/data/samples';

/** A connection recorded in a log, times on the recording's clock */
type RecordedConnection = { start: number; studioTime?: number; serverTime?: number; end?: number };

/** What a log says about the live session it recorded, see `readRecordingValue()` */
export type RecordingInfo = {
	host: string | undefined;
	/** The latest status of the connection to robot code */
	status: string | undefined;
	/** Connections to robot code */
	connections: RecordedConnection[];
	/** The latest status of the connection to Systemcore's own server */
	systemcoreStatus?: string;
	/** Connections to Systemcore's own server */
	systemcoreConnections?: RecordedConnection[];
	/** The time of the latest of these values */
	end: number;
};

/** Whether `name` is an entry Studio adds to recordings, which aren't shown */
export function isRecordingEntry(name: string): boolean {
	return name.startsWith(recordingPrefix);
}

/** Note a connection's status, `connected` starts a new one */
function readStatus(connections: RecordedConnection[], time: number, value: unknown): void {
	const last = connections.at(-1);
	if (value === 'connected') {
		connections.push({ start: time });
	} else if (last && last.end === undefined) {
		last.end = time;
	}
}

/** Read a value of an entry Studio added to a recording */
export function readRecordingValue(info: RecordingInfo, name: string, time: number, value: unknown): void {
	info.end = Math.max(info.end, time);
	const systemcore = (info.systemcoreConnections ??= []);
	const time64 = typeof value === 'bigint' ? Number(value) : undefined;
	switch (name) {
		case hiddenEntries.host:
			info.host = String(value);
			break;
		case hiddenEntries.status:
			info.status = String(value);
			readStatus(info.connections, time, value);
			break;
		case hiddenEntries.studioTime:
			if (info.connections.at(-1) && time64 !== undefined) {
				info.connections.at(-1)!.studioTime = time64;
			}
			break;
		case hiddenEntries.serverTime:
			if (info.connections.at(-1) && time64 !== undefined) {
				info.connections.at(-1)!.serverTime = time64;
			}
			break;
		case hiddenEntries.systemcoreStatus:
			info.systemcoreStatus = String(value);
			readStatus(systemcore, time, value);
			break;
		case hiddenEntries.systemcoreStudioTime:
			if (systemcore.at(-1) && time64 !== undefined) {
				systemcore.at(-1)!.studioTime = time64;
			}
			break;
		case hiddenEntries.systemcoreServerTime:
			if (systemcore.at(-1) && time64 !== undefined) {
				systemcore.at(-1)!.serverTime = time64;
			}
			break;
	}
}

/** When the recorded live session first connected to either server */
export function recordingStart(info: RecordingInfo): number | undefined {
	const starts = [info.connections[0]?.start, info.systemcoreConnections?.[0]?.start].filter(
		(start) => start !== undefined,
	);
	return starts.length === 0 ? undefined : Math.min(...starts);
}

/** When each connection ended, the start of the next one for a connection that was never closed, ex. after a crash */
function connectionEnds(connections: readonly RecordedConnection[], end: number): number[] {
	return connections.map((connection, index) => connection.end ?? connections[index + 1]?.start ?? end);
}

/**
 * When robot code wasn't connected, on the recording's clock: between its connections, and while only Systemcore's
 * server was connected before and after them
 */
export function recordedGaps(info: RecordingInfo, end: number): { start: number; end: number }[] {
	const { connections } = info;
	const ends = connectionEnds(connections, end);
	const gaps = connections.slice(1).flatMap((next, index) => {
		const start = ends[index]!;
		return start < next.start ? [{ start, end: next.start }] : [];
	});
	const systemcore = info.systemcoreConnections ?? [];
	if (connections.length === 0 || systemcore.length === 0) {
		return gaps;
	}
	const start = recordingStart(info)!;
	if (start < connections[0]!.start) {
		gaps.unshift({ start, end: connections[0]!.start });
	}
	const systemcoreEnd = Math.max(...connectionEnds(systemcore, end));
	if (ends.at(-1)! < systemcoreEnd) {
		gaps.push({ start: ends.at(-1)!, end: systemcoreEnd });
	}
	return gaps;
}

/** A recording read back as the live session it recorded, see `toLiveTimes()` */
export type RestoredRecording = {
	host: string;
	/** Whether the user disconnected the session, otherwise it reconnects */
	disconnected: boolean;
	/** When the session was last connected, on Studio's clock */
	disconnectedAt: number;
	start: number;
	gaps: { start: number; end: number }[];
	clock: RecordingClock;
	/** The recording's time Studio continues it from */
	time: number;
	/** Whether the recording still says it's connected to robot code, ex. after a crash */
	connected: boolean;
};

type TimedConnection = { start: number; studioTime: number; serverTime: number; end: number };

/** Connections Studio noted both clocks for, with when each ended */
function timedConnections(connections: readonly RecordedConnection[], end: number): TimedConnection[] {
	const timed = connections.filter(
		(connection) => connection.studioTime !== undefined && connection.serverTime !== undefined,
	);
	const ends = connectionEnds(timed, end);
	return timed.map(({ start, studioTime, serverTime }, index) => ({
		start,
		studioTime: studioTime!,
		serverTime: serverTime!,
		end: ends[index]!,
	}));
}

/**
 * Turn a recording's entries back into the live session's: types as NT4 names them, and samples moved from the
 * recording's clock to Studio's like the live session showed them. Each connection's samples move by the difference
 * between the clocks when it was made, and samples from before it go at its start. `end` is the recording's last time.
 * Returns `undefined` for a log Studio didn't record, without changing its entries.
 */
export function toLiveTimes(
	entries: Iterable<{ type: string; samples: Samples }>,
	info: RecordingInfo,
	end: number,
): RestoredRecording | undefined {
	const robotCode = timedConnections(info.connections, end);
	const systemcore = timedConnections(info.systemcoreConnections ?? [], end);
	// Either server's connections place samples, they're on the same clock
	const connections = [...robotCode, ...systemcore].toSorted((a, b) => a.start - b.start);
	if (info.host === undefined || connections.length === 0) {
		return undefined;
	}
	const deltas = connections.map((connection) => connection.studioTime - connection.start);
	// The latest end of the connections up to each one, since they can overlap
	let latestEnd = -Infinity;
	const coveredUntil = connections.map((connection) => (latestEnd = Math.max(latestEnd, connection.end)));
	/** The index of the last connection made at or before `time`, -1 before the first */
	const connectionAt = (time: number, from = 0): number => {
		let index = Math.max(from, -1);
		while (index < connections.length - 1 && connections[index + 1]!.start <= time) {
			index++;
		}
		return index;
	};
	const toLive = (time: number): number => time + deltas[Math.max(0, connectionAt(time))]!;

	const shifted = new Set<Float64Array>();
	for (const entry of entries) {
		// WPILOG names NT4's integers `int64`, the live session would replace entries whose type changed when reconnecting
		entry.type = entry.type === 'int64' ? 'int' : entry.type === 'int64[]' ? 'int[]' : entry.type;
		const { timestamps, length } = entry.samples;
		if (shifted.has(timestamps)) {
			continue;
		}
		shifted.add(timestamps);
		// Samples are sorted, so the connection they're in only moves forward
		let index = -1;
		for (let sample = 0; sample < length; sample++) {
			const time = timestamps[sample]!;
			index = connectionAt(time, index);
			if (index < 0) {
				timestamps[sample] = connections[0]!.studioTime;
			} else if (time > coveredUntil[index]! && index < connections.length - 1) {
				// Between connections, so it's from before the next one
				timestamps[sample] = connections[index + 1]!.studioTime;
			} else {
				timestamps[sample] = time + deltas[index]!;
			}
		}
	}

	const lastEnd = coveredUntil.at(-1)!;
	const clockFrom = robotCode.at(-1) ?? systemcore.at(-1)!;
	return {
		host: info.host,
		disconnected: info.status === 'disconnected' || info.systemcoreStatus === 'disconnected',
		disconnectedAt: toLive(lastEnd),
		start: connections[0]!.studioTime,
		gaps: recordedGaps(info, end).map((gap) => ({ start: toLive(gap.start), end: toLive(gap.end) })),
		clock: { shift: clockFrom.start - clockFrom.serverTime, offset: clockFrom.studioTime - clockFrom.serverTime },
		time: lastEnd,
		connected: info.status === 'connected',
	};
}
