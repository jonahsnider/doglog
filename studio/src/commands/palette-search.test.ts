import { expect, test } from 'vite-plus/test';
import fixture from '../../test-fixtures/command-search.json';
import { searchItems } from './palette-search';

// Both native apps rank the same commands with their own matchers
const items = fixture.items.map(({ label, keywords }) => ({
	id: label,
	label,
	keywords,
	icon: () => null,
	kind: 'Command' as const,
}));

test.each(Object.entries(fixture.best))('searching for %j runs %s', (query, label) => {
	expect(searchItems(items, query)[0]?.label).toBe(label);
});

test.each(fixture.none)('nothing matches %j', (query) => {
	expect(searchItems(items, query)).toEqual([]);
});

test.each(fixture.highlights)('searching for $query highlights its match in $label', ({ query, label, ranges }) => {
	expect(searchItems(items, query).find((item) => item.label === label)?.ranges).toEqual(ranges);
});
