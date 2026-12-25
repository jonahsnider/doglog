import { expect, test } from 'vite-plus/test';
import { DataSet } from '../data/data-set.ts';
import { entryPlacementsStore, moveToSection } from './sections.ts';
import { entryLocation, buildEntryTree, sectionEntryTree, entryTreeView } from './tree.ts';

test('dot-prefixed entries and groups start in Hidden and remain searchable', () => {
	const data = new DataSet(() => {});
	for (const name of ['/.metadata/.version', '/Alerts/.type', '/Alerts/errors', '/Voltage.raw']) {
		data.addEntry(name, 'string');
	}
	data.publish();
	const tree = buildEntryTree(data.snapshot.list);
	const { items, hidden } = sectionEntryTree(tree, {}, false);
	expect(items.map((node) => node.label)).toEqual(['Alerts', 'Voltage.raw']);
	expect(items[0]?.children?.map((node) => node.label)).toEqual(['errors']);
	expect(hidden.map((node) => node.label)).toEqual(['.metadata', 'Alerts']);
	expect(hidden[0]?.children?.map((node) => node.label)).toEqual(['.version']);
	expect(entryTreeView(hidden, [], '.type', 'hidden').rows.map((row) => row.item.value)).toEqual([
		'/Alerts',
		'/Alerts/.type',
	]);
});

test('a pin stays directly accessible while hidden siblings share a parent without duplicating its value', () => {
	const data = new DataSet(() => {});
	for (const name of ['/Arm', '/Arm/Angle', '/Arm/.name', '/Arm/.type']) {
		data.addEntry(name, 'string');
	}
	data.publish();
	const { items, hidden } = sectionEntryTree(buildEntryTree(data.snapshot.list), { '/Arm/Angle': 'pinned' }, false);
	expect(items[0]?.children?.map((node) => node.label)).toEqual(['/Arm/Angle']);
	expect(items[1]?.entry?.name).toBe('/Arm');
	expect(hidden.map((node) => node.label)).toEqual(['Arm']);
	expect(hidden[0]?.entry).toBeUndefined();
	expect(hidden[0]?.children?.map((node) => node.label)).toEqual(['.name', '.type']);
});

test('unhiding or pinning overrides default metadata placement', () => {
	moveToSection('/Alerts/.type', 'main');
	moveToSection('/.metadata', 'pinned');
	expect(entryPlacementsStore.get()).toEqual({ '/Alerts/.type': 'main', '/.metadata': 'pinned' });
	moveToSection('/Alerts/.type', 'hidden');
	moveToSection('/.metadata', 'hidden');
	expect(entryPlacementsStore.get()).toEqual({});
});

test('a hidden group with a single subgroup keeps its Unhide action during search', () => {
	const data = new DataSet(() => {});
	data.addEntry('/.metadata/Robot/version', 'string');
	data.publish();
	const { hidden } = sectionEntryTree(buildEntryTree(data.snapshot.list), {}, false);
	const view = entryTreeView(hidden, [], 'version', 'hidden');
	expect(view.rows.map((row) => row.item.value)).toEqual([
		'/.metadata',
		'/.metadata/Robot',
		'/.metadata/Robot/version',
	]);
});

test('reveal follows the placed row, skipping hidden context and compacted groups', () => {
	const data = new DataSet(() => {});
	for (const name of ['/Arm/A/B/C', '/Arm/A/B/D', '/Arm/E', '/Arm']) {
		data.addEntry(name, 'double');
	}
	data.publish();
	const { items, hidden } = sectionEntryTree(
		buildEntryTree(data.snapshot.list),
		{ '/Arm/A': 'pinned', '/Arm/E': 'hidden' },
		false,
	);
	expect(entryLocation(items, '/Arm/A/B/C')).toEqual({
		value: '/Arm/A/B/C',
		parents: ['pinned', '/Arm/A', '/Arm/A/B'],
	});
	expect(entryLocation(hidden, '/Arm/E')).toEqual({ value: '/Arm/E', parents: ['/Arm'] });
	expect(entryLocation(hidden, '/Arm')).toBeUndefined();
	expect(entryLocation(items, '/Arm/E')).toBeUndefined();
});
