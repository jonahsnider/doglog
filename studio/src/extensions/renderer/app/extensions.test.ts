import { expect, test } from 'vite-plus/test';
import { extensionSeason } from '@/widgets/field/seasons';
import { seasonId } from './extensions';

const files = { revision: '1', read: () => Promise.reject(new Error('unused')), report: () => {} };
const own = ['2019', '2024'].map((id) => extensionSeason('team', { id, name: id, length: 16, width: 8 }, files));

test("a season without an extension's ID is the extension's own field before a built-in year", () => {
	expect(seasonId('2019', 'team', own)).toBe('team:2019');
	expect(seasonId('2024', 'team', own)).toBe('team:2024');
	expect(seasonId('2025', 'team', own)).toBe('2025');
	expect(seasonId('other:2019', 'team', own)).toBe('other:2019');
});
test('a misspelled field stays one that is missing instead of showing the default season', () => {
	expect(seasonId('practice', 'team', own)).toBe('team:practice');
});
