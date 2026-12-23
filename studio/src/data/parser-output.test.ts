import { expect, test } from 'vite-plus/test';
import { ParserOutput } from '@/data/parser-output';

const batch = { name: 'Drive', type: 'double', timestamps: [1], values: [3] };

test('merges normalized paths and sorts by source time, retaining repeated samples and ties', () => {
	const output = new ParserOutput('CSV');
	output.add({ ...batch, timestamps: [2, 1, 1], values: [4, 3, 3], metadata: { unit: 'm' } });
	output.add({
		...batch,
		name: '/Drive',
		timestamps: new Float64Array([1000, 500]),
		timestampUnit: 'ms',
		values: new Int32Array([1, 2]),
	});
	const log = output.finish();
	expect(log.entries.size).toBe(1);
	const entry = log.entries.get('/Drive')!;
	expect(entry.metadata).toBe('{"unit":"m"}');
	expect(entry.samples.values()).toEqual([2, 3, 3, 1, 4]);
	expect([...entry.samples.timestamps]).toEqual([500000, 1000000, 1000000, 1000000, 2000000]);
	expect([log.start, log.end]).toEqual([500000, 2000000]);
});

test('shares a sorted clock by unit without changing input buffers', () => {
	const output = new ParserOutput('CSV');
	const timestamps = new Float64Array([2000, 1000]);
	const clock = { timestamps, timestampUnit: 'ns' };
	output.add({ ...batch, ...clock, values: new Float32Array([4, 5]) });
	output.add({
		...clock,
		name: 'Mode',
		type: 'string',
		values: { codes: new Uint32Array([1, 0]), dictionary: ['a', 'b'] },
	});
	output.add({ ...clock, name: 'Pair', type: 'double[]', values: [[1], [2, 3]] });
	output.add({ ...batch, timestamps, timestampUnit: 'us', name: 'Other', values: [0, 1] });
	const { entries } = output.finish();
	const drive = entries.get('/Drive')!.samples;
	expect([...drive.timestamps]).toEqual([1, 2]);
	expect(drive.values()).toEqual([5, 4]);
	expect(entries.get('/Mode')!.samples.timestamps).toBe(drive.timestamps);
	expect(entries.get('/Mode')!.samples.values()).toEqual(['a', 'b']);
	expect(entries.get('/Pair')!.samples.timestamps).toBe(drive.timestamps);
	expect(entries.get('/Pair')!.samples.values()).toEqual([[2, 3], [1]]);
	expect([...entries.get('/Other')!.samples.timestamps]).toEqual([1000, 2000]);
	expect([...timestamps]).toEqual([2000, 1000]);
});

test('uses byte offsets for timestamp ties across indexed columns', () => {
	const output = new ParserOutput('CSV');
	output.add({ ...batch, ends: new Float64Array([20]) });
	output.add({ ...batch, ends: new Float64Array([10]), values: [5] });
	expect(output.finish().entries.get('/Drive')!.samples.values()).toEqual([5, 3]);
});

test('validates nested geometry and registered fields and publishes their schemas', () => {
	const output = new ParserOutput('CSV');
	output.registerStruct('Reading', 'Pose2d pose;bool active');
	const pose = { translation: { x: 2, y: 3 }, rotation: { value: 1 } };
	const reading = { pose, active: true };
	output.add({ ...batch, type: 'struct:Reading[]', values: [[reading]] });
	const log = output.finish();
	expect(log.entries.get('/Drive')!.samples.values()).toEqual([[reading]]);
	expect(log.structSchemas.get('Translation2d')?.map((field) => field.name)).toEqual(['x', 'y']);
	expect(() => output.add({ ...batch, type: 'struct:Reading[]', values: [[{ pose: {}, active: true }]] })).toThrow(
		/CSV.*Drive.*Reading/u,
	);
});

test('accepts shared nested values and JSON text', () => {
	const output = new ParserOutput('CSV');
	const point = { x: 1, y: 2 };
	output.add({ ...batch, type: 'struct:Translation2d[]', values: [[point, point]] });
	output.add({ ...batch, name: 'Details', type: 'json', values: ['{"ok":true}'] });
	const { entries } = output.finish();
	expect(entries.get('/Drive')!.samples.value(0)).toEqual([point, point]);
	expect(entries.get('/Details')!.samples.value(0)).toBe('{"ok":true}');
});

test.each([
	{ type: 'raw' },
	{ type: 'formula' },
	{ type: 'struct:' },
	{ type: 'int', values: [1.2] },
	{ type: 'json', values: ['{'] },
	{ type: 'boolean[]', values: [[1]] },
	{ timestamps: [Infinity] },
	{ timestamps: ['1'] },
	{ timestampUnit: 'minutes' },
	{ values: [] },
	{ values: [Number.NaN] },
	{ values: Array.from({ length: 1 }) },
	{ metadata: [] },
	{ metadata: { date: new Date() } },
	{ ends: new Float64Array([-1]) },
	{ type: 'string', values: { codes: new Uint16Array([1]), dictionary: ['only'] } },
])('rejects malformed output with parser and entry context %j', (invalid) => {
	expect(() => new ParserOutput('CSV').add({ ...batch, ...invalid })).toThrow(/CSV.*\/Drive/u);
});

test('rejects conflicting declarations, cyclic data and recursive schemas', () => {
	const output = new ParserOutput('CSV');
	output.add(batch);
	expect(() => output.add({ ...batch, name: '/Drive', type: 'int' })).toThrow(/CSV.*Drive.*double.*int/u);
	const metadata: Record<string, unknown> = {};
	metadata['self'] = metadata;
	expect(() => output.add({ ...batch, metadata })).toThrow(/CSV.*Drive/u);
	expect(() => output.registerStruct('Link', 'Link next')).toThrow(/CSV.*Link/u);
	expect(() => output.registerStruct('Huge', 'double x[1000000]')).toThrow(/CSV.*Huge/u);
	expect(output.finish().structSchemas.size).toBe(0);
});
