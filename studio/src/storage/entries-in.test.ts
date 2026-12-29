import { expect, test } from 'vite-plus/test';
import paths from '../../test-fixtures/team-files.txt?raw';
import { entriesIn, searchFiles } from './entries-in';

const files = paths
	.trim()
	.split(/\r?\n/u)
	.map((path) => ({ path, size: 1, version: '1' }));

const names = (folder: string) => entriesIn(files, folder, []).map((entry) => entry.name);
const found = (folder: string, query: string) => searchFiles(files, folder, query).map((entry) => entry.path);

test('Files shows only immediate children, folders first and descending numeric order', () => {
	expect(names('')).toEqual(['2027', '2026', 'root.wpilog']);
	expect(names('2027')).toEqual(['CASJ', 'CAPH']);
	expect(names('2027/CAPH')).toEqual(['Q10', 'Q2', 'Q1', 'summary.wpilog']);
	expect(names('2027/CAPH/Q2')).toEqual(['robot10.wpilog', 'robot2.wpilog']);
});

test('searching Files finds paths from the current folder down', () => {
	// Folder names in the path match too, and numbers sort like they do while browsing
	expect(found('2027', 'caph/q')).toEqual([
		'2027/CAPH/Q10/robot.wpilog',
		'2027/CAPH/Q2/robot10.wpilog',
		'2027/CAPH/Q2/robot2.wpilog',
		'2027/CAPH/Q1/robot.wpilog',
	]);
	// Neither the current folder's own name nor a sibling starting with it matches
	expect(found('2027/CAPH/Q1', 'robot')).toEqual(['2027/CAPH/Q1/robot.wpilog']);
	expect(found('2027/CAPH', 'caph')).toEqual([]);
	expect(searchFiles([{ path: '.doglog/api-key', size: 1, version: '1' }], '', 'key')).toEqual([]);
});
