import { LoroDoc, UndoManager } from 'loro-crdt';
import { expect, test } from 'vite-plus/test';
import { readComputed, writeComputed } from './computed-doc.ts';
import { copyNotesAndComputed } from './doc.ts';

test('computed entries are saved one undo step at a time, merge across peers, and are copied', () => {
	const doc = new LoroDoc();
	const undo = new UndoManager(doc, { mergeInterval: 0 });
	writeComputed(doc, '/A', { formula: 'X', unit: 'in' });
	doc.commit();
	writeComputed(doc, '/A', { formula: 'X * 2' });
	doc.commit();
	expect([...readComputed(doc)]).toEqual([['/A', { formula: 'X * 2', unit: undefined }]]);
	undo.undo();
	expect(readComputed(doc).get('/A')).toEqual({ formula: 'X', unit: 'in' });

	// Peers adding different entries both keep them
	const peer = new LoroDoc();
	peer.import(doc.export({ mode: 'snapshot' }));
	writeComputed(peer, '/B', { formula: 'Y' });
	peer.commit();
	writeComputed(doc, '/A', undefined);
	doc.commit();
	doc.import(peer.export({ mode: 'snapshot' }));
	expect([...readComputed(doc).keys()]).toEqual(['/B']);

	const copy = new LoroDoc();
	copyNotesAndComputed(doc, copy);
	expect(readComputed(copy)).toEqual(readComputed(doc));
});
