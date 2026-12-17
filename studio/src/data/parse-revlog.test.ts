import { expect, test } from 'vite-plus/test';
import { addEmbeddedLogs } from '@/data/embedded-logs';
import { hasRevlogHeader } from '@/data/fetch-log';
import { readLogMatch } from '@/sync/log-names';
import { VendorLogReader } from '@/data/vendor-log-reader';

const status = [3, 0xb8, 5, 2, 0x10, 0x27, 0xc8, 0, 0x96, 0x11, 0x2c, 1];
const v1 = Uint8Array.of(0, 2, 16, 0xe8, 3, 0, 0, ...status);
const header = [0, 3, 8, ...new TextEncoder().encode('REVLOG'), 2, 0];
const timestamp = [0x40, 0x42, 15, 0, 0, 0, 0, 0];
const parse = (bytes: Uint8Array) => new VendorLogReader('revlog', bytes, () => {}).finish();

test('version 1 frames use milliseconds and keep complete records before a cut', () => {
	expect(hasRevlogHeader(v1)).toBe(true);
	const result = parse(Uint8Array.of(...v1, 0, 2, 16, 1));
	expect(result.unreadBytes).toBe(4);
	expect(result.start).toBe(1_000_000);
	expect(result.entries.get('/REV/Spark-3/APPLIED_OUTPUT')?.samples.value(0)).toBeCloseTo(0.308237);
});

test('version 2 keeps buses distinct and adds microsecond offsets to frame times', () => {
	const frame = (bus: number) => [0, 6, 24, ...timestamp, bus, 42, 0, ...status.slice(0, 4), 8, ...status.slice(4)];
	const buses = [0, 4, 6, 0, 1, 65, 1, 1, 66];
	const state = [0, 7, 16, ...timestamp, 0, 0, 0, 0, 0, 0, 0, 5];
	const bytes = Uint8Array.of(...header, ...buses, ...frame(0), ...frame(1), ...state);
	expect(hasRevlogHeader(bytes)).toBe(true);
	const { entries, end } = parse(bytes);
	expect(end).toBe(1_000_042);
	for (const bus of ['A', 'B']) {
		expect(entries.get(`/REV/${bus}/Spark-3/APPLIED_OUTPUT`)?.samples.length).toBe(1);
	}
	expect(entries.get('/DS:controlWord/enabled')?.samples.value(0)).toBe(true);
	expect(entries.get('/DS:controlWord/robotMode')?.samples.value(0)).toBe('autonomous');
});

test('embedded REV frames align with their capture and stay under the parent entry', async () => {
	const log = parse(v1);
	log.embeddedLogs.push({
		name: '/REVLOG',
		format: 'revlog',
		bytes: v1,
		captures: [{ end: v1.length, time: 3_000_000 }],
	});
	await addEmbeddedLogs(log);
	expect(log.entries.get('/REVLOG/REV/Spark-3/APPLIED_OUTPUT')?.samples.timestamps[0]).toBe(3_000_000);
});

test('rejects unsupported versions and files without signals', () => {
	expect(() => parse(Uint8Array.of(...header.slice(0, -2), 3, 1))).toThrow('version 3.1');
	expect(() => parse(v1.slice(0, -1))).toThrow('No supported signals');
});

test('dates firmware from the extended header and reads the match from Driver Station data', () => {
	const extended = [0, 3, 16, ...header.slice(3), ...timestamp];
	const firmware = [0, 5, 10, 0, 3, 0x26, 5, 2, 4, 26, 1, 0, 3];
	const match = [0, 8, 17, ...timestamp, 2, 18, 0, 0, 4, ...new TextEncoder().encode('CAPH')];
	const captureTimes: number[] = [];
	const firmwareOnly = new VendorLogReader(
		'revlog',
		Uint8Array.of(...extended, ...firmware),
		() => {},
		(_, time) => {
			captureTimes.push(time);
		},
	);
	expect(firmwareOnly.timeRange()).toEqual({ start: 1_000_000, end: 1_000_000 });
	expect(captureTimes).toEqual([1_000_000]);
	const { entries } = parse(Uint8Array.of(...extended, ...firmware, ...match));
	expect(entries.get('/REV/CAN_0/Spark-3/FIRMWARE')?.samples.valueAt(1_000_000)).toBe('26.1.3');
	expect(readLogMatch((name) => entries.get(name))?.label).toBe('CAPH Q18');
});

test('reads dashboard signals first and keeps untimed firmware out of the playback range', () => {
	const firmware = [0, 1, 10, 3, 0x26, 5, 2, 26, 1, 0, 4, 0, 0];
	const reader = new VendorLogReader('revlog', Uint8Array.of(...firmware, ...v1), () => {});
	const voltage = '/REV/Spark-3/VOLTAGE';
	expect(reader.read((name) => name === voltage)).toEqual([voltage]);
	expect(reader.entries.size).toBe(1);
	expect(reader.timeRange()).toEqual({ start: 1_000_000, end: 1_000_000 });
	const { entries } = reader.finish();
	expect(entries.get('/REV/Spark-3/FIRMWARE')?.samples.valueAt(1_000_000)).toBe('26.1.4');
	expect(entries.get('/REV/Spark-3/CURRENT')?.samples.timestamps).toBe(entries.get(voltage)?.samples.timestamps);
	expect(entries.get(voltage)?.metadata).toBe('{"unit":"V"}');
});

test('merges interleaved REV encoder signals with equal timestamps in frame order', () => {
	const frames: number[] = [];
	for (const [i, frame] of [3, 4, 3].entries()) {
		frames.push(0, 0, (3 + frame * 64) & 255, 0xb8 + (frame >> 2), 5, 7, 8, i + 1, 0, 0, 0, 0, 0, 0, 0);
	}
	const log = parse(Uint8Array.of(...header, 0, 6, 9 + frames.length, ...timestamp, 0, ...frames));
	const samples = log.entries.get('/REV/CAN_0/Encoder-3/TIMESTAMP')!.samples;
	expect(Array.from({ length: samples.length }, (_, i) => samples.value(i))).toEqual([1, 2, 3]);
});
