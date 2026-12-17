import { readFileSync } from 'node:fs';
import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { VendorLogReader, packNumbers } from '@/data/vendor-log-reader';
import { fromTransfer, transferables } from '@/data/samples';

// Simulator capture from hoot-parser, with both device and custom signals.
test('dashboard entries are readable before the remaining HOOT signals arrive', () => {
	const bytes = readFileSync(new URL('./fixtures/hoot-c21.hoot', import.meta.url));
	const reader = new VendorLogReader('hoot', bytes, () => {});
	const position = '/Phoenix6/sim/TalonFX-9/Position';
	const mode = '/Phoenix6/sim/TalonFX-9/ControlMode';
	expect(reader.read((name) => name === position)).toEqual([position]);
	const samples = reader.entries.get(position)!.samples;
	expect(samples.valueAt(820838)).toBe(0.85400390625);
	expect(samples.valueAt(820839)).toBe(-2.68701171875);
	expect(reader.entries.has(mode)).toBe(false);
	const log = reader.finish();
	expect(log.entries.get(mode)!.samples.timestamps).toBe(samples.timestamps);
	expect(log.entries.get('/names')!.samples.value(0)).toEqual(['a', 'beta', 'µ', '']);
	expect(log.unreadBytes).toBe(0);
});

test('shared frame times survive transfer and shift once for all fields', () => {
	const timestamps = Float64Array.from([10, 20, 20, 30, 40, 50]);
	const numbers = packNumbers(timestamps, Float64Array.from([0, 0, 1, 1, 1, 1])).toTransfer();
	const modes = { timestamps, length: 6, codes: Uint8Array.from([0, 0, 1, 0, 1, 1]), dictionary: ['Off', 'On'] };
	const [numeric, encoded] = structuredClone([numbers, modes] as const, {
		transfer: [...new Set([...transferables(numbers), ...transferables(modes)])],
	});
	const data = new DataSet(() => {});
	const a = data.addEntry('/voltage', 'double', fromTransfer(numeric));
	const b = data.addEntry('/mode', 'string', fromTransfer(encoded));
	data.shift(100);
	expect(a.samples.valueAt(120)).toBe(1);
	expect(b.samples.valueAt(120)).toBe('On');
	expect(b.samples.valueAt(130)).toBe('Off');
	b.samples.trimBefore(140);
	expect(b.samples.values()).toEqual(['On', 'On']);
	expect([...a.samples.timestamps]).toEqual([110, 120, 120, 130, 140, 150]);
});

test('numeric runs keep exact values across backward seeks, formula access and insertion', () => {
	const values = [-0, -0, -0, 0, 0, 0, Number.NaN, Number.NaN, Number.NaN, 4, 4, 4];
	const packed = packNumbers(
		Float64Array.from(values, (_, i) => i * 10),
		Float64Array.from(values),
	);
	expect(packed.valueAt(100)).toBe(4);
	expect(packed.valueAt(60)).toBeNaN();
	expect(packed.valueAt(20)).toBe(-0);
	expect(packed.valueAt(30)).toBe(0);
	const copy = packed.copy();
	expect([...packed.numbers]).toEqual(values);
	copy.push(15, 7);
	expect(copy.values()).toEqual([...values.slice(0, 2), 7, ...values.slice(2)]);
});
