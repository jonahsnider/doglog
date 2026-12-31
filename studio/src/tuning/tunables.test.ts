import { AliasEntry } from '@/data/alias-entry';
import { ProcessorEntry } from '@/data/processor-entry';
import { DataLogWriter } from 'wpilog-parser';
import { connectLive } from '@/data/live-source';
import { fakeNt } from '@/data/fake-nt';
import { Recorder } from '@/data/recorder';
import { suggestTunables } from './suggestions';
import type { Entry } from '@/data/data-store';
import { expect, test } from 'vite-plus/test';
import { DataSet } from '@/data/data-set';
import { resolveBindings } from '@doglog/dashboards/widgets/bindings';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { listSections, tuningBindings } from './sections';
import { applyTunables, changedValues, defaultValue, findTunables } from './tunables';

test('a topic outside the tuning tables is writable only while explicitly mutable', async ({ onTestFinished }) => {
	const data = new DataSet(() => {});
	const { nt, subscriptions } = fakeNt();
	const writes: unknown[] = [];
	nt.setValue = (name, value) => {
		writes.push([name, value]);
	};
	onTestFinished(connectLive(nt, data, new Recorder(new DataLogWriter(), 'localhost'), () => {}));
	await Promise.resolve();

	const { listener } = subscriptions.get('/')!;
	const name = '/DSOptions/UseVision';
	listener.announce?.({ name, type: 'boolean', properties: {} });
	listener.value?.(name, 'boolean', true, 1);
	const entry = data.entries.get(name)!;
	const tuning = widgetDefinitions.tuning;
	expect(tuning.roles!(entry, [])).toEqual([]);
	expect(findTunables([entry])).toEqual([]);
	listener.properties?.(name, { mutable: true });
	expect(tuning.roles!(entry, [])).toHaveLength(1);
	const tunables = findTunables([entry]);
	expect(tunables).toMatchObject([{ table: 'DSOptions', label: 'UseVision', mutable: true }]);
	const alias = new AliasEntry('/Display', entry);
	const derived = new ProcessorEntry(
		'/Tunables/Derived',
		'boolean',
		() => {},
		async () => {},
	);
	expect(findTunables([entry, alias, derived])).toEqual(tunables);
	await Promise.all(
		[alias, derived].map(async (synthetic) => {
			await expect(applyTunables([{ ...tunables[0]!, entry: synthetic }], { [synthetic.name]: false })).rejects.toThrow(
				synthetic.name,
			);
		}),
	);
	await applyTunables(tunables, { [name]: false });
	listener.properties?.(name, { mutable: null });
	expect(findTunables([entry])).toEqual([]);
	await expect(applyTunables(tunables, { [name]: true })).rejects.toThrow(name);
	listener.announce?.({ name, type: 'boolean', properties: { mutable: true } });
	expect(findTunables([entry])).toHaveLength(1);
	listener.unannounce?.(name);
	await expect(applyTunables(tunables, { [name]: true })).rejects.toThrow(name);
	expect(writes).toEqual([[name, false]]);
});

test('copy changes preserves precision and excludes unchanged values and unknown defaults', () => {
	const data = new DataSet(() => {});
	const gain = data.addEntry('/Tunables/kP', 'double', undefined, { default: 2 });
	const points = data.addEntry('/Tunables/Map', 'double[]', undefined, { default: [0, 1] });
	const unknown = data.addEntry('/Tunables/Unknown', 'boolean');
	data.addSample(gain, 1, 2.0123456);
	data.addSample(points, 1, [0, 1]);
	data.addSample(unknown, 1, true);
	const tunables = findTunables([gain, points, unknown]);
	expect(changedValues(tunables)).toBe('/Tunables/kP = 2.0123456');
	data.addSample(gain, 2, 2);
	data.addSample(points, 2, [3, 4]);
	expect(changedValues(tunables)).toBe('/Tunables/Map = [3,4]');
});

test('a followed table includes new tunables once, including nested tables but not sibling prefixes', () => {
	const data = new DataSet(() => {});
	const bindings = resolveBindings<Entry>(
		widgetDefinitions.tuning,
		[
			{ id: 'arm', name: '/Tunables/Arm/*' },
			{ id: 'joint', name: '/Tunables/Arm/Joint/*' },
		],
		() => undefined,
	);
	const names = () =>
		listSections(tuningBindings(bindings, [...data.entries.values()]), 0).tunables.map((tunable) => tunable.entry.name);
	data.addEntry('/Tunables/Arm/kP', 'double');
	data.addEntry('/Tunables/Armature/kP', 'double');
	data.addEntry('/Tunables/Arm/Hidden', 'double', undefined, { robust: true });
	expect(names()).toEqual(['/Tunables/Arm/kP']);
	data.addEntry('/Tunables/Arm/Joint/kD', 'double');
	expect(names()).toEqual(['/Tunables/Arm/kP', '/Tunables/Arm/Joint/kD']);
});

test('an integer array cannot restore a fractional code default', () => {
	const data = new DataSet(() => {});
	const map = data.addEntry('/Tunables/Map', 'int[]', undefined, { default: [0, 0.5] });
	expect(defaultValue(findTunables([map])[0]!)).toBeUndefined();
});

test('suggest only the top three groups by distinct visible signals, breaking ties alphabetically', () => {
	const data = new DataSet(() => {});
	const signal = (name: string) => data.addEntry(name, 'double').name;
	const bindings = [
		{ id: 'flywheel', name: signal('/Flywheel/Speed') },
		{ id: 'turret', name: signal('/Turret/Position') },
		{ id: 'height', name: signal('/Elevator/Height') },
		{ id: 'target', name: signal('/Robot/elevatorTarget') },
		{ id: 'angle', name: signal('/Arm/Angle') },
		{ id: 'duplicate', name: '/Arm/Angle' },
		{ id: 'drive', name: signal('/Drive/Speed'), hidden: true },
		{ id: 'intake', name: signal('/Intake/Speed'), pin: 'other.wpilog' },
		{ id: 'array', name: data.addEntry('/Wrist/Angles', 'double[]').name },
		{ id: 'missing', name: '/Shooter/Speed' },
		{ id: 'warmup', name: signal('/Warmup') },
	];
	const names = [
		'Flywheel/kP',
		'Turret/kP',
		'Arm/kP',
		'Elevator/PID/kP',
		'Robot/Elevator/kG',
		'Drive/kP',
		'Intake/kP',
		'Shooter/kP',
		'Elevator/kD',
		'Elevator/kI',
		'Warm/kP',
		'Wrist/kP',
		'Robot/Climber/kP',
	];
	const entries = names.map((name) =>
		data.addEntry(`/Tunables/${name}`, 'double', undefined, { mutable: name !== 'Elevator/kI' }),
	);
	const suggestions = suggestTunables(
		{ kind: 'pane', id: 'a', widget: { type: 'graph', config: { bindings } } },
		entries,
		new Map([['/Tunables/Elevator/kD', true]]),
		[
			{
				id: 'live',
				name: 'Live',
				index: 0,
				labeled: false,
				label: 'Live',
				entryNamed: (name) => data.entries.get(name),
			},
		],
	);
	expect(suggestions).toEqual([
		{ label: 'Elevator', score: 2, names: ['/Tunables/Elevator/PID/kP', '/Tunables/Robot/Elevator/kG'] },
		{ label: 'Arm', score: 1, names: ['/Tunables/Arm/kP'] },
		{ label: 'Flywheel', score: 1, names: ['/Tunables/Flywheel/kP'] },
	]);
});
