import type { EntryType, LogColumn, LogWriter } from '../../../packages/extension-sdk/src/parser';
import { registerRevlogColumns } from '@/data/revlog-columns';
import { syntheticRevlog } from '@/data/synthetic-revlog';
import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { packNumbers } from '@/data/vendor-log-reader';
import { fromTransfer, transferables } from '@/data/samples';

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

test('REV columns expose shared microsecond clocks and record boundaries to an SDK writer', async () => {
	const bytes = syntheticRevlog(2);
	const columns = new Map<string, LogColumn<EntryType>>();
	const writer: Pick<LogWriter, 'registerColumn' | 'setProgress'> = {
		setProgress() {},
		registerColumn(column) {
			columns.set(column.name, column);
		},
	};
	expect(registerRevlogColumns(bytes, writer)).toBe(bytes.length);
	const voltage = columns.get('/REV/CAN_0/Spark-8/VOLTAGE')!;
	const current = columns.get('/REV/CAN_0/Spark-8/CURRENT')!;
	expect(voltage.timestampUnit).toBe('us');
	expect(voltage.timestamps).toEqual(Float64Array.of(0, 20_000));
	expect(voltage.timestamps).toBe(current.timestamps);
	expect(voltage.ends).toBe(current.ends);
	expect(voltage.ends?.at(-1)).toBe(bytes.length);
	expect(voltage.metadata).toEqual({ unit: 'V' });
	expect(await voltage.read()).toBeInstanceOf(Float64Array);
});
