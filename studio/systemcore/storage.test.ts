import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeSharing } from '@doglog/dashboards/dashboards/doc';
import { LoroDoc } from 'loro-crdt';
import { expect, test } from 'vite-plus/test';
import { openStorage } from './storage';

test('a restart keeps independent edits and older snapshots cannot roll them back', () => {
	const dir = mkdtempSync(join(tmpdir(), 'studio-'));
	const path = join(dir, 'studio.sqlite');
	const scope = 'robot:one';
	const id = '0123456789abcdef';
	let storage = openStorage(path);
	try {
		const a = new LoroDoc();
		writeSharing(a, { scope });
		const b = a.fork();
		a.getMap('dashboard').set('name', 'Intake');
		b.getMap('dashboard').set('locked', true);
		const first = a.export({ mode: 'snapshot' });
		storage.merge(scope, id, first);
		storage.close();
		storage = openStorage(path);
		storage.merge(scope, id, b.export({ mode: 'snapshot' }));
		expect(storage.merge(scope, id, first)).toBeUndefined();
		const restored = new LoroDoc();
		restored.import(storage.load(scope).get(id)!);
		expect(restored.getMap('dashboard').toJSON()).toMatchObject({ name: 'Intake', locked: true });
		expect(storage.load('robot:two').size).toBe(0);
	} finally {
		storage.close();
		rmSync(dir, { recursive: true });
	}
});

test('guest copies keep their original team and stay isolated across link lifetimes', () => {
	const storage = openStorage(':memory:');
	try {
		const id = '0123456789abcdef';
		const doc = new LoroDoc();
		writeSharing(doc, { scope: 'cloud:one' });
		const snapshot = doc.export({ mode: 'snapshot' });
		expect(storage.merge('robot:one', id, snapshot)).toBeUndefined();
		expect(storage.merge('guest:first', id, snapshot)).toBeDefined();
		writeSharing(doc, { scope: 'cloud:two' });
		expect(storage.merge('guest:first', id, doc.export({ mode: 'snapshot' }))).toBeUndefined();
		expect(storage.load('guest:second').size).toBe(0);
		expect(storage.merge('guest:second', id, doc.export({ mode: 'snapshot' }))).toBeDefined();
	} finally {
		storage.close();
	}
});
