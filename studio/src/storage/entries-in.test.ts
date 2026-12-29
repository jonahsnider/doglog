import { expect, test } from 'vite-plus/test';
import paths from '../../test-fixtures/team-files.txt?raw';
import { entriesIn } from './entries-in';

test('Files shows only immediate children, folders first and descending numeric order', () => {
	const files = paths
		.trim()
		.split(/\r?\n/u)
		.map((path) => ({ path, size: 1, version: '1' }));
	const names = (folder: string) => entriesIn(files, folder, []).map((entry) => entry.name);
	expect(names('')).toEqual(['2027', '2026', 'root.wpilog']);
	expect(names('2027')).toEqual(['CASJ', 'CAPH']);
	expect(names('2027/CAPH')).toEqual(['Q10', 'Q2', 'Q1', 'summary.wpilog']);
	expect(names('2027/CAPH/Q2')).toEqual(['robot10.wpilog', 'robot2.wpilog']);
});
