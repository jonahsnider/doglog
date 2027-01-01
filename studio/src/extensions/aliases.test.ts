import { parseStructSpecification } from 'wpilog-parser';
import { expect, test } from 'vite-plus/test';
import { strToU8, zipSync } from 'fflate';
import { DataSet } from '@/data/data-set';
import { ProcessorEntry } from '@/data/processor-entry';
import { orderAliases } from './alias-order';
import { unpackExtension } from './manifest';
import { resolveProcessors } from './processors';

function unpack(aliases: Record<string, string[]>) {
	return unpackExtension(
		zipSync({
			'manifest.json': strToU8(
				JSON.stringify({ id: 'example', name: 'Example', version: '1.0.0', studioVersion: '2026.7.0', aliases }),
			),
		}),
	).manifest;
}

test('an extension can supply just aliases, with valid paths and no circular folder references', () => {
	expect(unpack({ '/Drive': ['/Swerve'] }).widgets).toEqual([]);
	expect(() => unpack({ '/Drive': [] })).toThrow('aliases');
	expect(() => unpack({ '/Drive': ['Swerve'] })).toThrow('aliases');
	expect(() => unpack({ '/Drive': ['/Pose/X'], '/Pose': ['/Drive'] })).toThrow('aliases');
	expect(
		orderAliases([
			['/A', ['/B']],
			['/B', ['/A']],
			['/C', ['/other']],
		]),
	).toEqual([['/C', ['/other']]]);
});

test('each source chooses one subtree, shares history through chains and keeps real entries', () => {
	const rules = orderAliases([
		['/Velocity', ['/Drive/Speed']],
		['/Drive', ['/Swerve', '/Legacy']],
	]);
	const refresh = (data: DataSet) => resolveProcessors(data, new Map(), [], undefined, rules);
	const old = new DataSet(() => {});
	const speed = old.addEntry('/Legacy/Speed', 'double');
	old.addSample(speed, 1, 2);
	refresh(old);
	expect(old.entries.get('/Velocity')?.samples).toBe(speed.samples);
	old.setDefinedFormulas(new Map([['/Twice', { formula: '`Drive/Speed` * 2' }]]));
	old.publish();
	expect(old.entries.get('/Twice')?.samples.values()).toEqual([4]);
	const data = new DataSet(() => {});
	data.addEntry('/Legacy/Only', 'double');
	const current = data.addEntry('/NT:/Swerve/Speed', 'double');
	data.addEntry('/NT:/Swerve/Heading', 'double');
	const logged = data.addEntry('/Drive/Heading', 'double');
	refresh(data);
	expect(data.entries.get('/Drive/Heading')).toBe(logged);
	expect(data.entries.has('/Drive/Only')).toBe(false);
	expect(data.entries.get('/Velocity')?.samples).toBe(current.samples);
	expect(data.toTransfer().entries).toHaveLength(4);
	const replacement = old.addEntry('/Swerve/Speed', 'double');
	refresh(old);
	expect(old.entries.get('/Velocity')?.samples).toBe(replacement.samples);
	const real = old.addEntry('/Drive/Speed', 'double');
	refresh(old);
	expect(old.entries.get('/Velocity')?.samples).toBe(real.samples);
	resolveProcessors(old, new Map(), []);
	expect(old.entries.has('/Velocity')).toBe(false);
	expect(old.entries.get('/Drive/Speed')).toBe(real);
});

test('late struct fields replace extension outputs and appear under folder aliases', () => {
	const data = new DataSet(() => {});
	const point = data.addEntry('/Point', 'struct:Point');
	data.addSample(point, 10, { x: 4, y: 8 });
	data.addEntry('/Fallback', 'double');
	data.publish();
	const rules = orderAliases([
		['/Point/x', ['/Fallback']],
		['/Location', ['/Point']],
	]);
	resolveProcessors(data, new Map(), [], undefined, rules);
	const y = new ProcessorEntry(
		'/Point/y',
		'double',
		() => {},
		() => Promise.resolve(),
	);
	data.setExtensionEntries([], [y]);
	data.addStructSchema('Point', parseStructSpecification('double x;double y'));
	data.publish();
	expect(data.entries.get('/Point/x')?.samples.values()).toEqual([4]);
	expect(data.entries.get('/Point/y')?.samples.values()).toEqual([8]);
	resolveProcessors(data, new Map(), [], undefined, rules);
	expect(data.entries.get('/Location/y')?.samples).toBe(data.entries.get('/Point/y')?.samples);
});
