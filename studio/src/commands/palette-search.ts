import { go } from 'fuzzysort';
import type { PaletteItem } from '@/commands/palette-items';
import { matchRanges } from '@/entries/search';

/** The text an item is found by, its label after its parent's */
function searchText(item: PaletteItem): string {
	return item.parent === undefined ? item.label : `${item.parent} › ${item.label}`;
}

/** The items with every item listed under them, so searching finds an option's choices without choosing the option */
export function withNested(items: readonly PaletteItem[]): PaletteItem[] {
	return items.flatMap((item) => [
		item,
		// Items are made for each search, so they're changed in place
		...(item.items
			? withNested(item.items().map((nested) => Object.assign(nested, { parent: searchText(item) })))
			: []),
	]);
}

export function searchItems(items: readonly PaletteItem[], query: string): PaletteItem[] {
	const results = go(query.trim(), withNested(items), {
		keys: [searchText, (item) => item.keywords?.join(' ') ?? ''],
		threshold: 0,
	});
	return results.map((result) => {
		const indexes = result[0]?.indexes ?? [];
		return Object.assign(result.obj, { ranges: indexes.length > 0 ? matchRanges(indexes) : undefined });
	});
}
