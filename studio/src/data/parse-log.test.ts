import { parseStructSpecification } from 'wpilog-parser';
import { logIndexer } from '@/data/parse-log';
import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { getEntry, getVisibleEntry, setActiveData } from '@/data/data-store';
import { parseLog, LogReader } from '@/data/log-reader';
import { fromTransfer, transferables } from '@/data/samples';
import { syntheticLog } from '@/data/synthetic-log';

const log = syntheticLog(64 * 1024);
const parse = (bytes: Uint8Array) => parseLog(bytes, () => {});
const withTail = (tail: Uint8Array) => {
	const bytes = new Uint8Array(log.length + tail.length);
	bytes.set(log);
	bytes.set(tail, log.length);
	return bytes;
};

test('a complete log is read completely', () => {
	expect(parse(log).unreadBytes).toBe(0);
});

test('a partial last record is unread', () => {
	// The first record's header, without its payload
	expect(parse(withTail(log.subarray(12, 17))).unreadBytes).toBe(5);
});

// Like a log from a robot that lost power, where the file system reserved blocks it never wrote and they hold leftover data
test('leftover data after the last record is unread, and its records are not loaded', () => {
	// A record for an entry that was never started, then one that happens to look like a number for a real entry
	const tail = new Uint8Array([0x01, 0xff, 0xff, 0, 0, 0x00, 5, 8, 0, 0, 0, 0, 0, 0, 0, 0xf0, 0x3f]);
	const { unreadBytes, entries } = parse(withTail(tail));
	expect(unreadBytes).toBe(tail.length);
	expect(entries.get('/Robot/SystemStats/BatteryVoltage')?.samples.values()).toEqual(
		parse(log).entries.get('/Robot/SystemStats/BatteryVoltage')?.samples.values(),
	);
});

/** A record with a 1 byte entry ID and payload size, and an 8 byte timestamp in microseconds */
function record(entryId: number, timestamp: bigint, payload: Uint8Array): Uint8Array {
	const bytes = new Uint8Array(11 + payload.length);
	bytes.set([0x70, entryId, payload.length]);
	new DataView(bytes.buffer).setBigInt64(3, timestamp, true);
	bytes.set(payload, 11);
	return bytes;
}

function startPayload(entryId: number, name: string, type: string): Uint8Array {
	const strings = [name, type, ''].map((text) => new TextEncoder().encode(text));
	const bytes = new Uint8Array(5 + strings.reduce((total, text) => total + 4 + text.length, 0));
	const view = new DataView(bytes.buffer);
	view.setUint32(1, entryId, true);
	let offset = 5;
	for (const text of strings) {
		view.setUint32(offset, text.length, true);
		bytes.set(text, offset + 4);
		offset += 4 + text.length;
	}
	return bytes;
}

function double(...values: number[]): Uint8Array {
	const bytes = new Uint8Array(values.length * 8);
	const view = new DataView(bytes.buffer);
	for (const [index, value] of values.entries()) {
		view.setFloat64(index * 8, value, true);
	}
	return bytes;
}

// Like a Limelight's NetworkTables values that were set before the robot started logging, which have negative timestamps
test('values set before the log started are values at its start, and the log still ends at its last record', () => {
	const tail = [
		record(0, 0n, startPayload(200, '/Limelight/tx', 'double')),
		// Set 2 s before the log started, then logged out of order with an older value
		record(200, -2_000_000n, double(2)),
		record(200, -5_000_000n, double(1)),
		// An entry that's also logged at the start of the log, which is newer
		record(1, -5_000_000n, double(42)),
	];
	const { start, end, entries } = parse(withTail(new Uint8Array(tail.flatMap((bytes) => Array.from(bytes)))));
	const plain = parse(log);

	expect(end).toBe(plain.end);
	expect(entries.get('/Limelight/tx')?.samples.valueAt(start!)).toBe(2);
	expect(entries.get('/Robot/SystemStats/BatteryVoltage')?.samples.values()).toEqual(
		plain.entries.get('/Robot/SystemStats/BatteryVoltage')?.samples.values(),
	);
});

test('recorded NetworkTables schemas provide struct fields without appearing as entries', () => {
	const tail = [
		record(0, 0n, startPayload(200, 'NT:/.schema/struct:Pair', 'structschema')),
		record(200, 0n, new TextEncoder().encode('double a;double b')),
		record(0, 0n, startPayload(201, 'NT:/Pair', 'struct:Pair')),
		record(201, 500n, double(2, 7)),
	];
	const { entries, structSchemas } = parse(withTail(new Uint8Array(tail.flatMap((bytes) => Array.from(bytes)))));

	expect(entries.has('/NT:/.schema/struct:Pair')).toBe(false);
	expect(structSchemas.get('Pair')).toEqual(parseStructSpecification('double a;double b'));
	expect(entries.get('/NT:/Pair')?.samples.valueAt(500)).toEqual({ a: 2, b: 7 });
});

test("a value that doesn't match its struct schema is skipped, and later records are still loaded", () => {
	const tail = [
		record(0, 0n, startPayload(200, '/.schema/struct:Pair', 'structschema')),
		record(200, 0n, new TextEncoder().encode('double a;double b')),
		record(0, 0n, startPayload(201, '/Pair', 'struct:Pair')),
		record(0, 0n, startPayload(202, '/After', 'double')),
		record(201, 500n, double(2, 7)),
		// 4 bytes, but the schema needs 16
		record(201, 1_000n, new Uint8Array(4)),
		record(201, 1_500n, double(-3, 9)),
		record(202, 2_000n, double(3)),
	];
	const { entries } = parse(withTail(new Uint8Array(tail.flatMap((bytes) => Array.from(bytes)))));

	const samples = entries.get('/Pair')!.samples;
	expect([...samples.timestamps.subarray(0, samples.length)]).toEqual([500, 1500]);
	expect(samples.values()).toEqual([
		{ a: 2, b: 7 },
		{ a: -3, b: 9 },
	]);
	expect(entries.get('/After')?.samples.values()).toEqual([3]);
});

test('nested structs and variable-length arrays keep their fields after worker and window transfers', () => {
	const tail = [
		record(0, 0n, startPayload(200, '/Poses', 'struct:Pose[]')),
		record(200, 1_000n, double()),
		record(200, 2_000n, double(2, 7, -3, 9)),
		record(200, 3_000n, double(4, -1)),
		record(0, 0n, startPayload(201, '/.schema/struct:Pose', 'structschema')),
		record(201, 0n, new TextEncoder().encode('Point translation; double angle')),
		record(0, 0n, startPayload(202, '/.schema/struct:Point', 'structschema')),
		record(202, 0n, new TextEncoder().encode('double x')),
	];
	const reader = new LogReader(withTail(new Uint8Array(tail.flatMap((bytes) => Array.from(bytes)))));
	reader.read((name) => name === '/Poses');
	const data = new DataSet(() => {}, new Map(reader.structSchemas));
	const { type, samples } = reader.entries.get('/Poses')!;
	const transfer = samples.toTransfer();
	expect(transfer).toHaveProperty('structs');
	const received = fromTransfer(structuredClone(transfer, { transfer: transferables(transfer) }));
	data.addEntry('/Poses', type, received);
	const otherWindow = new DataSet(() => {});
	otherWindow.addTransfer(structuredClone(data.toTransfer()));
	otherWindow.publish();
	expect(otherWindow.entries.get('/Poses/1/translation/x')?.samples.values()).toEqual([-3]);
	expect(otherWindow.entries.get('/Poses/1/translation/x')?.samples.valueAt(2_000)).toBe(-3);
	expect(otherWindow.entries.get('/Poses')?.samples.valueAt(1_000)).toEqual([]);
	expect(otherWindow.entries.get('/Poses')?.samples.valueAt(3_000)).toEqual([{ translation: { x: 4 }, angle: -1 }]);
	expect(received.valueAt(2_000)).toEqual([
		{ translation: { x: 2 }, angle: 7 },
		{ translation: { x: -3 }, angle: 9 },
	]);
});

test('a log with no readable entries throws', () => {
	const bytes = new Uint8Array(76);
	bytes.set(log.subarray(0, 12));
	expect(() => parse(bytes)).toThrow("It's damaged, and none of it could be read.");
});

test('transferring priority samples before completing a streamed index preserves the rest of the log', () => {
	const bytes = withTail(log.subarray(12, 17));
	const expected = parse(bytes);
	const name = '/Robot/SystemStats/BatteryVoltage';
	const bound = (n: string) => n === name;
	const indexer = logIndexer(bound);
	for (let end = 31; end < bytes.length; end += 997) {
		indexer.scan(bytes.subarray(0, end));
	}
	indexer.scan(bytes);
	const reader = new LogReader(indexer);
	expect(reader.timeRange()).toEqual({ start: expected.start, end: expected.end });
	expect(reader.canTransferEarly).toBe(true);
	expect(reader.read(bound)).toEqual([name]);
	const samples = reader.entries.get(name)!.samples.toTransfer();
	const received = fromTransfer(structuredClone(samples, { transfer: transferables(samples) }));
	const parsed = reader.finish();
	expect(parsed.unreadBytes).toBe(5);
	expect(parsed.entries.size).toBe(expected.entries.size);
	parsed.entries.get(name)!.samples = received;
	for (const [key, entry] of expected.entries) {
		const actual = parsed.entries.get(key)!.samples;
		expect(actual.values()).toEqual(entry.samples.values());
		expect(actual.timestamps.subarray(0, actual.length)).toEqual(
			entry.samples.timestamps.subarray(0, entry.samples.length),
		);
	}
});

test('packing deferred structs copies odd-sized records and skips padding', () => {
	const tail = [
		record(0, 0n, startPayload(200, '/.schema/struct:Reading', 'structschema')),
		record(200, 0n, new TextEncoder().encode('int32 value; uint8 status')),
		record(0, 0n, startPayload(201, '/Reading', 'struct:Reading')),
		record(201, 1_000n, new Uint8Array([1, 2, 3, 4, 5, 99])),
		record(201, 2_000n, new Uint8Array([255, 255, 255, 255, 7])),
	];
	const indexer = logIndexer(() => false);
	indexer.scan(withTail(new Uint8Array(tail.flatMap((bytes) => Array.from(bytes)))));
	const samples = new LogReader(indexer).finish().entries.get('/Reading')!.samples;
	expect(samples.toTransfer()).toMatchObject({
		structs: { bytes: new Uint8Array([1, 2, 3, 4, 5, 255, 255, 255, 255, 7]) },
	});
	expect(samples.values()).toEqual([
		{ value: 0x04030201, status: 5 },
		{ value: -1, status: 7 },
	]);
});

test('a binding can use a catalog field while widgets wait for real samples', ({ onTestFinished }) => {
	const catalog = new DataSet(() => {});
	catalog.addEntry('/Drive/Position', 'struct:Point');
	catalog.addStructSchema('Point', parseStructSpecification('double x'));
	catalog.publish();
	const data = new DataSet(() => {}, catalog.structSchemas);
	data.setLogCatalog(catalog.entries);
	setActiveData(data);
	onTestFinished(() => setActiveData(undefined));
	const field = '/Drive/Position/x';
	expect(getVisibleEntry(field)?.kind).toBe('number');
	expect(getEntry(field)).toBeUndefined();

	const point = data.addEntry('/Drive/Position', 'struct:Point');
	data.addSample(point, 15, { x: 42 });
	setActiveData(data);
	expect(getVisibleEntry(field)?.samples.valueAt(15)).toBe(42);
	expect(getVisibleEntry(field)).toBe(getEntry(field));
});

function readSplit(...records: Uint8Array[]) {
	const bytes = new Uint8Array([log.subarray(0, 12), ...records].flatMap((part) => Array.from(part)));
	const indexer = logIndexer(() => false);
	indexer.scan(bytes.subarray(0, 32));
	indexer.scan(bytes);
	return new LogReader(indexer).finish();
}

test('a split log recovers samples before their Start records and still stops at a damaged tail', () => {
	const tail = record(3, 4n, double(4));
	const parsed = readSplit(
		record(1, 1n, double(1)),
		record(2, 2n, double(2)),
		record(0, 5n, startPayload(2, '/B', 'double')),
		record(0, 5n, startPayload(1, '/A', 'double')),
		record(1, 3n, double(3)),
		tail,
	);
	expect(parsed.recovered).toBe(true);
	expect(parsed.entries.get('/A')?.samples.values()).toEqual([1, 3]);
	expect(parsed.entries.get('/B')?.samples.values()).toEqual([2]);
	expect(parsed.unreadBytes).toBe(tail.length);
});

test('a later Start timestamp alone needs no recovery', () => {
	const parsed = readSplit(record(0, 5n, startPayload(1, '/A', 'double')), record(1, 1n, double(1)));
	expect(parsed.recovered).toBe(false);
	expect(parsed.start).toBe(1);
});

test('a split log with an undeclared entry is still rejected', () => {
	expect(() => readSplit(record(1, 1n, double(1)), record(0, 5n, startPayload(2, '/B', 'double')))).toThrow(/damaged/u);
});

test.each([
	{
		type: 'h264',
		codec: 'avc1.42C016',
		key: [0, 0, 0, 1, 9, 16, 0, 0, 1, 103, 66, 192, 22, 0, 0, 1, 104, 1, 0, 0, 1, 101, 1],
		delta: [0, 0, 1, 65, 10],
	},
	{
		type: 'h265',
		codec: 'hev1.1.6.L63.90',
		key: [
			0, 0, 1, 64, 1, 12, 0, 0, 1, 66, 1, 1, 1, 96, 0, 0, 3, 0, 144, 0, 0, 3, 0, 0, 3, 0, 63, 0, 0, 1, 68, 1, 193, 0, 0,
			1, 40, 1, 128,
		],
		delta: [0, 0, 1, 2, 1, 128],
	},
	{ type: 'vp8', codec: 'vp8', key: [16, 0, 0, 157, 1, 42, 128, 2, 104, 1], delta: [49, 2, 3] },
])('a $type camera seeks from raw keyframes without metadata', async ({ type, codec, key, delta }) => {
	const parsed = readSplit(
		record(0, 0n, startPayload(1, '/Front', `video:${type}`)),
		record(1, 1n, Uint8Array.from(delta)),
		record(1, 3n, Uint8Array.from(delta)),
		record(1, 2n, Uint8Array.from(key)),
		record(1, 4n, Uint8Array.from(key)),
	);
	const video = parsed.entries.get('/Front')!.video!;
	expect(video.frames[1]!.codec).toBe(codec);
	expect([...video.times]).toEqual([1, 2, 3, 4]);
	expect(video.frames.map((frame) => frame.key)).toEqual([-1, 1, 1, 3]);
	const group = video.bytes.slice(video.frames[1]!.offset, video.frames[3]!.offset);
	expect(new Uint8Array(await group.arrayBuffer())).toEqual(Uint8Array.of(...key, ...delta));
});
