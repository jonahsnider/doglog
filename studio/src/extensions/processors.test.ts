import { createDashboard, deleteDashboard } from '@/dashboards/dashboards';
import { createPane } from '@doglog/dashboards/panes/layout';
import { createWidget } from '@doglog/dashboards/widgets/bindings';
import { getWidgetType } from '@/widgets/registry';
import { setActiveData } from '@/data/data-store';
import { fakeNt } from '@/data/fake-nt';
import { connectLive } from '@/data/live-source';
import { settingsStore, updateSettings } from '@/settings';
import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import type { Extension } from './manager';
import { type ExtensionProcessor, unpackExtension } from './manifest';
import { strToU8, zipSync } from 'fflate';
import { resolveProcessors } from './processors';
import type { ProcessorHost } from './processor-run';

const extension: Extension = {
	key: 'test',
	active: true,
	baseUrl: '',
	source: 'local',
	manifest: { id: 'analysis', name: 'Analysis', widgets: [], version: '1.0.0', studioVersion: '2026.7.0' },
};

function candidate(id: string, ...inputs: string[]) {
	const processor: ExtensionProcessor = {
		id,
		name: id,
		entrypoint: 'processor.js',
		inputs,
		outputs: { [`/${id}`]: 'double' },
	};
	return { processor, extension };
}

const archive = (...processors: ExtensionProcessor[]) =>
	zipSync({
		'manifest.json': strToU8(JSON.stringify({ ...extension.manifest, processors })),
		'processor.js': strToU8('export default {}'),
	});
test('processor archives require the bundle and a contribution with a unique ID', () => {
	const processor = candidate('a', '/raw').processor;
	expect(unpackExtension(archive(processor)).manifest.processors).toEqual([processor]);
	expect(() => unpackExtension(archive({ ...processor, entrypoint: 'missing.js' }))).toThrow('missing');
	expect(() => unpackExtension(archive(processor, processor))).toThrow('unique');
	expect(() => unpackExtension(archive({ ...processor, outputs: undefined }))).toThrow('processors');
	const markers = { ...processor, outputs: undefined, annotationGroups: ['Shots'] };
	expect(unpackExtension(archive(markers)).manifest.processors).toEqual([markers]);
});

test('processors run on demand, merge input history, chain and restart after late samples', async () => {
	const data = new DataSet(() => {});
	const a = data.addEntry('/a', 'double');
	const b = data.addEntry('/b', 'double');
	data.addSample(a, 1_000_000, 1);
	data.addSample(a, 3_000_000, 3);
	data.addSample(b, 2_000_000, 2);
	const aliases: [string, string[]][] = [
		['/selected', ['/sum', '/b']],
		['/input', ['/a']],
	];
	const first = candidate('sum', '/input', '/b');
	const second = candidate('total', '/selected');
	const candidates = [second, first, candidate('cycle', '/cycle2'), candidate('cycle2', '/cycle')];
	let starts = 0;
	const host = (_data: DataSet, { processor }: typeof first): ProcessorHost => ({
		start() {
			starts++;
			let total = 0;
			return Promise.resolve((samples) =>
				Promise.resolve({
					kind: 'results',
					results: samples.map(({ value, name }) => {
						expect(processor.inputs).toContain(name);
						total += Number(value);
						return { [`/${processor.id}`]: total };
					}),
				}),
			);
		},
		error(error) {
			throw error;
		},
		publish() {},
		reset() {},
		dispose() {},
	});
	const runs = resolveProcessors(data, new Map(), candidates, host, aliases);
	expect(runs.size).toBe(2);
	expect(starts).toBe(0);
	expect(data.toTransfer().entries.map(({ name }) => name)).toEqual(['/a', '/b']);
	const total = data.entries.get('/total')!.samples;
	const update = () => {
		for (const run of runs.values()) {
			run.update();
		}
		return total.values();
	};
	await expect.poll(update).toEqual([1, 4, 10]);
	expect(starts).toBe(2);
	data.addSample(a, 4_000_000, 4);
	await expect.poll(update).toEqual([1, 4, 10, 20]);
	expect(starts).toBe(2);
	data.addSample(b, 2_500_000, 5);
	await expect.poll(update).toEqual([1, 4, 12, 23, 38]);
	expect(starts).toBe(4);
	expect(total.timestamps.slice(0, total.length)).toEqual(
		new Float64Array([1_000_000, 2_000_000, 2_500_000, 3_000_000, 4_000_000]),
	);
	const logged = data.addEntry('/sum', 'double');
	const next = resolveProcessors(data, runs, candidates, host, aliases);
	expect(next.size).toBe(1);
	resolveProcessors(data, next, [], host);
	expect(data.entries.get('/sum')).toBe(logged);
	expect(data.entries.has('/total')).toBe(false);
});

test('reduced bandwidth follows an alias through chained processors to live topics', async ({ onTestFinished }) => {
	const data = new DataSet(() => {});
	const before = settingsStore.get().reduceLiveBandwidth;
	updateSettings({ reduceLiveBandwidth: true });
	const widget = createWidget(getWidgetType('graph')!, ['/selected']);
	const dashboard = createDashboard('top', { layout: { ...createPane(), widget } });
	const { nt, subscriptions, state } = fakeNt();
	const disconnect = connectLive(nt, data, undefined, undefined);
	onTestFinished(() => {
		disconnect();
		setActiveData(undefined);
		deleteDashboard(dashboard.id);
		updateSettings({ reduceLiveBandwidth: before });
	});
	const { listener } = subscriptions.get('/')!;
	for (const name of ['/a', '/b']) {
		listener.announce?.({ name, type: 'double', properties: {} });
	}
	await Promise.resolve();
	expect(state.priority).toMatchObject({ topics: ['/selected'] });
	const runs = resolveProcessors(
		data,
		new Map(),
		[candidate('sum', '/a', '/b'), candidate('total', '/sum')],
		undefined,
		[['/selected', ['/total']]],
	);
	setActiveData(data);
	await Promise.resolve();
	expect(state.priority).toMatchObject({ topics: ['/a', '/b'] });
	resolveProcessors(data, runs, []);
});
