import { decompress } from '@/data/decompress';
import { controlBits, controlDataName, controlWordEntries, driverStationEntries } from '@/data/driver-station';
import { builtinParsers } from './builtin-parsers';
import { readParser } from './parser-port';
import type { EmbeddedLog, ParsedLog } from '@/data/parse-log';
import { findEntry, readableEmbeddedLogFormats, type Value } from '@/data/samples';
import { isCompressedLog } from '@/data/compressed-log';

// Times are in µs

/** An embedded log this close to the robot's clock is on the robot's clock, ex. one written by the robot itself */
const sameClockTolerance = 50_000;
/** How far apart the same enable or disable can be in a log and an embedded log once lined up, ex. from network latency */
const edgeTolerance = 250_000;

/** When the robot was enabled (`rising`) or disabled */
type Edge = { time: number; rising: boolean };

/** Boolean entries for whether the robot is enabled besides WPILib's and AdvantageKit's, ex. Phoenix's in HOOT logs */
const enabledEntries = ['/RobotEnable', '/DS:controlWord/enabled'];

type SelectParser = (file: File, port: MessagePort) => void;
type Selection = {
	format?: string;
	error?: string;
	name: string;
	port?: MessagePort;
	retry?: boolean;
	disabled?: boolean;
};

async function readBuiltin(embedded: EmbeddedLog, format: string) {
	if (!readableEmbeddedLogFormats.has(format)) {
		return undefined;
	}
	const bound = new CaptureBound(embedded.captures);
	const bytes = isCompressedLog(embedded.bytes) ? await decompress(embedded.bytes) : embedded.bytes;
	const reader = builtinParsers[format === 'revlog' ? 'revlog' : 'wpilog'];
	const child = new reader.Reader(bytes, () => {}, bytes === embedded.bytes ? bound.add : undefined).finish();
	return { embedded, child, bound };
}

async function selectEmbedded(embedded: EmbeddedLog, select: SelectParser, warn: (message: string) => void) {
	const file = new File([embedded.bytes], `embedded.${embedded.format}`);
	const { port1, port2 } = new MessageChannel();
	try {
		return await new Promise<Awaited<ReturnType<typeof readBuiltin>>>((resolve, reject) => {
			let active: MessagePort | undefined;
			let retry = false;
			const failed = (error: unknown) => {
				active?.close();
				active = undefined;
				if (retry) {
					port1.postMessage({ failure: error instanceof Error ? error.message : String(error) }, []);
				} else {
					reject(error instanceof Error ? error : new Error(String(error)));
				}
			};
			port1.addEventListener('message', ({ data }: MessageEvent<Selection>) => {
				if (data.disabled === true) {
					if (active) {
						failed(new Error('The parser was disabled.'));
					}
					return;
				}
				retry = data.retry === true;
				if (data.error !== undefined) {
					reject(new Error(data.error));
				} else if (data.port) {
					active = data.port;
					const bound = new CaptureBound(embedded.captures);
					void readParser(
						{ kind: 'parser', port: data.port, name: data.name, contents: file },
						() => false,
						() => {},
						warn,
						undefined,
						bound.add,
					).then((child) => resolve({ embedded, child, bound }), failed);
				} else if (data.format === undefined) {
					resolve(undefined);
				} else {
					void readBuiltin(embedded, data.format).then(resolve, failed);
				}
			});
			port1.start();
			select(file, port2);
		});
	} finally {
		port1.postMessage('done', []);
		port1.close();
	}
}

/**
 * Add the entries of the embedded logs Studio reads under the name of the entry each is embedded in, ex.
 * `/WPILOG/Arm/Angle`. Embedded logs that can't be read are left out, their entries are still listed and can be exported.
 */
export async function addEmbeddedLogs(
	log: ParsedLog,
	suffixes: string[] = [],
	select?: SelectParser,
	warn: (message: string) => void = () => {},
): Promise<void> {
	if (log.embeddedLogs.length === 0) {
		return;
	}
	// Read before the first await, while the parent still owns the buffers.
	const robot = enableEdges(log);
	const children = await Promise.all(
		log.embeddedLogs.map(async (embedded) => {
			try {
				if (select && suffixes.includes(`.${embedded.format}`)) {
					return await selectEmbedded(embedded, select, warn);
				}
				return await readBuiltin(embedded, embedded.format);
			} catch (error) {
				warn(`${embedded.name}: ${String(error)}`);
				return undefined;
			}
		}),
	);
	for (const result of children) {
		if (result) {
			addEmbeddedLog(log, result.embedded, result.child, robot, result.bound);
		}
	}
}

function addEmbeddedLog(
	log: ParsedLog,
	embedded: EmbeddedLog,
	child: ParsedLog,
	robot: Edge[],
	bound: CaptureBound,
): void {
	if (child.start === undefined || child.end === undefined) {
		return;
	}

	const offset = clockOffset(robot, embedded, bound?.bound, child);
	const shifted = new Set<Float64Array>();
	for (const [name, entry] of child.entries) {
		if (!shifted.has(entry.samples.timestamps)) {
			shifted.add(entry.samples.timestamps);
			for (let i = 0; i < entry.samples.length; i++) {
				entry.samples.timestamps[i]! += offset;
			}
		}
		if (entry.video) {
			for (const i of entry.video.times.keys()) {
				entry.video.times[i]! += offset;
			}
		}
		log.entries.set(`${embedded.name}${name}`, entry);
	}
	for (const [name, fields] of child.structSchemas) {
		if (!log.structSchemas.has(name)) {
			log.structSchemas.set(name, fields);
		}
	}
	log.start = Math.min(log.start ?? Infinity, child.start + offset);
	log.end = Math.max(log.end ?? -Infinity, child.end + offset);
}

/**
 * What to add to an embedded log's times to put them on the robot's clock, since they can be on any clock, ex. a
 * coprocessor's. Lined up by when it was captured, or by when the robot was enabled and disabled if every capture was late.
 */
function clockOffset(robot: Edge[], embedded: EmbeddedLog, bound: number | undefined, child: ParsedLog): number {
	// Without it, it started about when it was first captured
	const guess = bound ?? embedded.captures[0]!.time - child.start!;
	const edges = edgeOffset(robot, enableEdges(child), bound, guess);
	// The bound is as close as the most prompt capture, enables well before it show that every capture was late
	const offset = edges !== undefined && (bound === undefined || edges < bound - edgeTolerance) ? edges : guess;
	return Math.abs(offset) <= sameClockTolerance ? 0 : offset;
}

/**
 * The largest offset an embedded log's clock can have: data is written before it's captured, so every record happened
 * no later than the capture that added it. Captures that were held back, ex. while the log was paused, only give looser
 * limits, so this is as close as the most prompt capture.
 */
class CaptureBound {
	bound: number | undefined;
	private readonly captures: EmbeddedLog['captures'];

	constructor(captures: EmbeddedLog['captures']) {
		this.captures = captures;
	}

	/** Add a record by where it ends in the file and its time, in any order */
	readonly add = (end: number, timestamp: number): void => {
		// The first capture the whole record was in, or the last one
		let low = 0;
		let high = this.captures.length - 1;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (this.captures[middle]!.end < end) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		this.bound = Math.min(this.bound ?? Infinity, this.captures[low]!.time - timestamp);
	};
}

/** When the robot was enabled and disabled, from a log's Driver Station data. Empty without it. */
function enableEdges({ entries }: ParsedLog): Edge[] {
	const find = (names: readonly string[], type: string) =>
		names.map((name) => findEntry(entries, name)).find((entry) => entry?.type === type && entry.samples.length > 0);
	const flag = find([...driverStationEntries.map(([name]) => name), ...enabledEntries], 'boolean');
	const controlWord = find(controlWordEntries, 'struct:ControlWord');
	const bits = find([controlDataName], 'int64');
	const source = flag ?? controlWord ?? bits;
	if (!source) {
		return [];
	}
	const isEnabled = (value: Value | undefined): boolean => {
		if (source === flag) {
			return value === true;
		}
		if (source === controlWord) {
			return typeof value === 'object' && !Array.isArray(value) && value['enabled'] === true;
		}
		return (Number(value) & controlBits.enabled) !== 0;
	};
	const { samples } = source;
	const edges: Edge[] = [];
	for (let i = 1; i < samples.length; i++) {
		const enabled = isEnabled(samples.value(i));
		if (enabled !== isEnabled(samples.value(i - 1))) {
			edges.push({ time: samples.timestamps[i]!, rising: enabled });
		}
	}
	return edges;
}

/**
 * The offset that lines up the most of an embedded log's enables and disables with the robot's, or `undefined` if none
 * do. Offsets past `bound` are left out, since data can't be captured before it happened, and ties go to the one
 * closest to `guess`, ex. when the robot was enabled several times and the embedded log only has one of them.
 *
 * The offset comes from the enables when any line up. Devices tell they're disabled when the enable signal stops coming,
 * so their logs can show disables late.
 */
function edgeOffset(robot: Edge[], embedded: Edge[], bound: number | undefined, guess: number): number | undefined {
	let best: { difference: number; rising: boolean }[] = [];
	let bestDistance = Infinity;
	for (const from of embedded) {
		for (const to of robot) {
			const candidate = to.time - from.time;
			if (from.rising !== to.rising || (bound !== undefined && candidate > bound + edgeTolerance)) {
				continue;
			}
			const differences = embedded.flatMap((edge) => {
				const match = robot.find(
					(other) => other.rising === edge.rising && Math.abs(other.time - edge.time - candidate) <= edgeTolerance,
				);
				return match ? [{ difference: match.time - edge.time, rising: edge.rising }] : [];
			});
			const distance = Math.abs(candidate - guess);
			if (differences.length > best.length || (differences.length === best.length && distance < bestDistance)) {
				best = differences;
				bestDistance = distance;
			}
		}
	}
	const enables = best.filter(({ rising }) => rising);
	const differences = (enables.length > 0 ? enables : best).map(({ difference }) => difference);
	// The median, so one edge with unusual latency doesn't move the rest
	return differences.toSorted((a, b) => a - b)[Math.floor(differences.length / 2)];
}
