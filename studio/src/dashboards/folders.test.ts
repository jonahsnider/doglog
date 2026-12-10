import { LoroDoc } from 'loro-crdt';
import { expect, test } from 'vite-plus/test';
import {
	createFolder,
	foldersEmptiedBy,
	getTreeDoc,
	importTree,
	moveItems,
	readTree,
	setFoldersClosed,
} from './folders.ts';

const top = { parentId: undefined, afterId: undefined };

function outline(scope: string, open: readonly string[]): string[] {
	return readTree(scope, open).map(
		(row) => `${'-'.repeat(row.depth)}${row.kind === 'folder' ? row.folder.name : row.id}`,
	);
}

test('open dashboards in a closed folder show where it was, and reopening puts them back', () => {
	const open = ['a', 'b', 'c'];
	const season = createFolder('closing', open, top, 'Season');
	const week = createFolder('closing', open, { parentId: season, afterId: undefined }, 'Week 1');
	moveItems('closing', open, ['b'], { parentId: week, afterId: undefined });
	moveItems('closing', open, ['c'], { parentId: season, afterId: week });
	expect(outline('closing', open)).toEqual(['Season', '-Week 1', '--b', '-c', 'a']);

	setFoldersClosed('closing', open, [season], 1);
	expect(outline('closing', open)).toEqual(['Week 1', '-b', 'c', 'a']);
	setFoldersClosed('closing', open, [season], undefined);
	expect(outline('closing', open)).toEqual(['Season', '-Week 1', '--b', '-c', 'a']);
});

test('concurrent edits list every dashboard once, without putting a folder inside itself', () => {
	const open = ['a', 'b'];
	const arm = createFolder('merging', open, top, 'Arm');
	const elevator = createFolder('merging', open, top, 'Elevator');
	const peer = new LoroDoc();
	peer.import(getTreeDoc('merging').export({ mode: 'snapshot' }));
	const tree = peer.getTree('sidebar');
	const node = (id: string) => tree.getNodes().find((other) => other.data.get('id') === id)!;
	// The peer moves Elevator into Arm while this device moves Arm into Elevator, and both add a node for `b`
	tree.move(node(elevator).id, node(arm).id);
	const duplicate = tree.createNode(node(arm).id);
	duplicate.data.set('kind', 'dashboard');
	duplicate.data.set('id', 'b');
	peer.commit();
	moveItems('merging', open, [arm], { parentId: elevator, afterId: undefined });
	importTree('merging', peer.export({ mode: 'update' }));

	const rows = readTree('merging', open);
	expect(
		rows
			.filter((row) => row.kind === 'dashboard')
			.map((row) => row.id)
			.toSorted(),
	).toEqual(['a', 'b']);
	expect(
		rows
			.filter((row) => row.kind === 'folder')
			.map((row) => row.depth)
			.toSorted((a, b) => a - b),
	).toEqual([0, 1]);
});

test('moving the last items out of folders removes them, and what they kept closed takes their place', () => {
	const open = ['a', 'b', 'c'];
	const season = createFolder('emptying', open, top, 'Season');
	const notes = createFolder('emptying', open, { parentId: season, afterId: undefined }, 'Notes');
	const week = createFolder('emptying', open, { parentId: season, afterId: notes }, 'Week 1');
	moveItems('emptying', open, ['b', 'c'], { parentId: week, afterId: undefined });
	// `c` is closed, so Week 1 only shows `b`
	const shown = ['a', 'b'];
	moveItems('emptying', shown, ['b'], top);
	// Season still shows Notes, an empty folder that was never left
	expect(outline('emptying', shown)).toEqual(['b', 'Season', '-Notes', 'a']);
	moveItems('emptying', shown, [notes], top);
	expect(outline('emptying', shown)).toEqual(['Notes', 'b', 'a']);
	// Reopening `c` puts it where Week 1 was
	expect(outline('emptying', open)).toEqual(['Notes', 'b', 'c', 'a']);
});

test('closing what a folder shows closes the folders around it', () => {
	const open = ['a', 'b', 'c'];
	const season = createFolder('closing-last', open, top, 'Season');
	const week = createFolder('closing-last', open, { parentId: season, afterId: undefined }, 'Week 1');
	moveItems('closing-last', open, ['b'], { parentId: week, afterId: undefined });
	moveItems('closing-last', open, ['c'], { parentId: season, afterId: week });
	expect(foldersEmptiedBy('closing-last', open, ['b'])).toEqual([week]);
	expect(foldersEmptiedBy('closing-last', open, ['b', 'c'])).toEqual([week, season]);
	expect(foldersEmptiedBy('closing-last', open, ['a'])).toEqual([]);
});
