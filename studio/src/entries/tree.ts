// oxlint-disable max-lines -- Tree construction, placement, expansion, and search work on the same rows.
import { type TreeRow, visibleTreeRows } from '@ui-sdk/core/tree';
import type { Entry } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { compactGroups, mergeSingleFields } from '@/entries/merged-rows';
import { labelRanges, searchEntries } from '@/entries/search';
import { entryPlacement, type EntryPlacements, type EntrySection } from '@/entries/sections';

/** An entry or group in the entry browser tree, in the tree's item data shape. A node can be both, ex. `/Arm` and `/Arm/Angle` are both entries. */
export type EntryTreeNode = {
	/** Unique full path, ex. `/Arm/Angle` */
	readonly value: string;
	/** Last path segment, ex. `Angle`, or the full path for the top of a pinned entry or group */
	readonly label: string;
	entry?: Entry;
	/**
	 * The only field of the struct `entry`, nested as deep as it goes, ex. the `variant` of an enum logged as a struct.
	 * The row shows its value instead of listing it, and widgets that can't show the struct bind it instead.
	 */
	field?: Entry;
	/** Ancestors organize hidden descendants. The root of a hidden subtree owns the Unhide action. */
	hiddenRole?: 'ancestor' | 'root';
	/** Only set on the Pinned section's header */
	section?: 'pinned';
	/** Only set on groups, the tree treats any item with children as a branch */
	children?: EntryTreeNode[];
};

export type EntryTreeRow = TreeRow & { readonly item: EntryTreeNode; readonly section: EntrySection };

/** What the entry browser shows for the current expanded groups and search query */
export type EntryTreeView = {
	/** The hierarchy the tree navigates, only matches and their parent groups while searching */
	readonly items: EntryTreeNode[];
	readonly expanded: string[];
	readonly rows: EntryTreeRow[];
	/** Ranges of each node's label that matched, keyed by path, as `[start, end, start, end, ...]`. Only set while searching. */
	readonly highlights?: ReadonlyMap<string, readonly number[]>;
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const robotOutputPaths = [
	'/Telemetry',
	'/NT:/Telemetry',
	'/Robot',
	'/RealOutputs',
	'/AdvantageKit/RealOutputs',
	'/NT:/AdvantageKit/RealOutputs',
];

function sortNodes(nodes: EntryTreeNode[]): void {
	nodes.sort((a, b) => collator.compare(a.label, b.label));
	for (const node of nodes) {
		if (node.children) {
			sortNodes(node.children);
		}
	}
}

/** Group entries into a tree by the `/`-separated segments of their names */
export function buildEntryTree(entries: readonly Entry[]): EntryTreeNode[] {
	const root: EntryTreeNode[] = [];
	const nodes = new Map<string, EntryTreeNode>();

	for (const entry of entries) {
		let siblings = root;
		let node: EntryTreeNode | undefined;
		let path = '';
		// Names start with `/`, skip the empty segment before it
		for (const segment of entry.name.split('/').slice(1)) {
			if (node) {
				siblings = node.children ??= [];
			}
			path += `/${segment}`;
			node = nodes.get(path);
			if (!node) {
				node = { value: path, label: segment };
				nodes.set(path, node);
				siblings.push(node);
			}
		}
		if (node) {
			node.entry = entry;
		}
	}

	sortNodes(root);
	return mergeSingleFields(root);
}

/**
 * Move pinned and hidden entries and groups out of the tree. Pinned ones are put in a Pinned section before the rest of the tree,
 * which is left out when nothing is pinned unless `showEmptyPinned` is set, ex. so entries can be dragged into it.
 */
export function sectionEntryTree(
	tree: readonly EntryTreeNode[],
	placements: EntryPlacements,
	showEmptyPinned: boolean,
): { items: EntryTreeNode[]; hidden: EntryTreeNode[] } {
	const pins: EntryTreeNode[] = [];
	function place(
		nodes: readonly EntryTreeNode[],
		parentHidden: boolean,
	): { main: EntryTreeNode[]; hidden: EntryTreeNode[] } {
		const main: EntryTreeNode[] = [];
		const hidden: EntryTreeNode[] = [];
		for (const node of nodes) {
			const section = entryPlacement(node.value, placements);
			const isHidden = section === 'hidden' || (parentHidden && section !== 'pinned');
			const children = node.children && place(node.children, isHidden);
			if (!isHidden && children && children.hidden.length > 0) {
				hidden.push({ value: node.value, label: node.label, children: children.hidden, hiddenRole: 'ancestor' });
			}
			const branches = isHidden ? children?.hidden : children?.main;
			if (!node.entry && (!branches || branches.length === 0)) {
				continue;
			}
			const { children: _children, ...leaf } = node;
			const placed: EntryTreeNode = leaf;
			if (section === 'hidden') {
				placed.hiddenRole = 'root';
			}
			if (branches && branches.length > 0) {
				placed.children = branches;
			}
			if (section === 'pinned') {
				pins.push({ ...placed, label: node.value });
			} else if (isHidden) {
				hidden.push(placed);
			} else {
				main.push(placed);
			}
		}
		return { main, hidden };
	}

	const sections = place(tree, false);
	const main = compactGroups(sections.main);
	const pinned = compactGroups(pins.toSorted((a, b) => collator.compare(a.value, b.value)));
	return {
		items:
			pinned.length > 0 || showEmptyPinned
				? [{ value: 'pinned', label: 'Pinned', section: 'pinned', children: pinned }, ...main]
				: main,
		hidden: compactGroups(sections.hidden),
	};
}

/** The groups expanded by default, see `defaultGroups()`. `toggled` are the groups expanded or collapsed since. */
export function expandedGroups(items: readonly EntryTreeNode[], toggled: ReadonlySet<string>): string[] {
	const defaults = defaultGroups(items);
	const isDefault = new Set(defaults);
	return [...defaults.filter((value) => !toggled.has(value)), ...[...toggled].filter((value) => !isDefault.has(value))];
}

/** The groups whose expanded state differs from their default, the inverse of `expandedGroups()` */
export function toggledGroups(items: readonly EntryTreeNode[], expanded: readonly string[]): Set<string> {
	const defaults = new Set(defaultGroups(items));
	const now = new Set(expanded);
	return new Set([
		...expanded.filter((value) => !defaults.has(value)),
		...[...defaults].filter((value) => !now.has(value)),
	]);
}

/** Follow the displayed hierarchy, including pinned groups and fields folded into a struct row. */
export function entryLocation(
	nodes: readonly EntryTreeNode[],
	name: string,
): { value: string; parents: string[] } | undefined {
	for (const node of nodes) {
		if (node.entry?.name === name || node.field?.name === name) {
			return { value: node.value, parents: [] };
		}
		if (node.children) {
			const child = entryLocation(node.children, name);
			if (child) {
				return { value: child.value, parents: [node.value, ...child.parents] };
			}
		}
	}
	return undefined;
}

/** Paths of the groups the named entries are in, ex. `/Arm` and `/Arm/Wrist` for `/Arm/Wrist/Angle` */
export function ancestorGroups(names: Iterable<string>): Set<string> {
	const groups = new Set<string>();
	for (const name of names) {
		for (let end = name.indexOf('/', 1); end !== -1; end = name.indexOf('/', end + 1)) {
			groups.add(name.slice(0, end));
		}
	}
	return groups;
}

function defaultGroups(items: readonly EntryTreeNode[], topLevel = true): string[] {
	const lone =
		topLevel && items.filter((node) => node.children !== undefined && node.section === undefined).length === 1;
	return items.flatMap((node) => {
		if (!node.children) {
			return [];
		}
		const output = robotOutputPaths.some((path) => node.value === path || node.value.startsWith(`${path}/`));
		const nested = robotOutputPaths.some((path) => path.startsWith(`${node.value}/`))
			? defaultGroups(node.children, false)
			: [];
		return node.section === 'pinned' || lone || output || nested.length > 0 ? [node.value, ...nested] : [];
	});
}

/**
 * The hierarchy and rows to show. Children of expanded groups are shown.
 * With a search query, only entries whose names or struct types fuzzy match it and their parent groups are shown, all expanded.
 * `tree` comes from `sectionEntryTree()`, which compacts chains of groups. Search compacts the groups it leaves with one group in them too.
 */
export function entryTreeView(
	tree: EntryTreeNode[],
	expanded: string[],
	query: string,
	section: EntrySection = 'main',
): EntryTreeView {
	const search = searchTree(tree, query);
	if (!search) {
		return { items: tree, expanded, rows: sectionRows(visibleTreeRows(tree, expanded), section) };
	}

	const filter = (nodes: readonly EntryTreeNode[]): EntryTreeNode[] =>
		nodes.flatMap((node) => {
			const children = node.children && filter(node.children);
			if (children && children.length > 0) {
				return [{ ...node, children }];
			}
			if (node.entry && search.matches.has(node.entry.name)) {
				// Groups without matching children are shown as plain entries
				const { children: _children, ...leaf } = node;
				return [leaf];
			}
			return [];
		});
	// Groups left with one group in them are compacted too
	const items = compactGroups(filter(tree));

	const groups: string[] = [];
	const matchedBelow = ancestorGroups(search.positions.keys());
	const highlights = new Map<string, number[]>();
	const visit = (nodes: readonly EntryTreeNode[]) => {
		for (const node of nodes) {
			if (node.children) {
				// An array or struct missing from the tree, ex. one the edited widget can't show, otherwise lists every element when a group it's in matches
				if (!isFieldGroup(node) || matchedBelow.has(node.value)) {
					groups.push(node.value);
				}
				visit(node.children);
			}
			const ranges = labelRanges(node, search.positions);
			if (ranges) {
				highlights.set(node.value, ranges);
			}
		}
	};
	visit(items);
	return { items, expanded: groups, rows: sectionRows(visibleTreeRows(items, groups), section), highlights };
}

/** Whether a group is an array's elements or a struct's fields, or a struct nested in one */
function isFieldGroup(node: EntryTreeNode): boolean {
	let first = node;
	while (first.children) {
		first = first.children[0]!;
	}
	return first.entry instanceof FieldEntry && first.entry.root.name.length <= node.value.length;
}

/** Apply manual expands and collapses to search results without rerunning the search or changing which entries match. */
export function toggleSearchGroups(
	view: EntryTreeView,
	toggled: ReadonlySet<string>,
	section: EntrySection = 'main',
): EntryTreeView {
	if (!view.highlights || toggled.size === 0) {
		return view;
	}
	const defaults = new Set(view.expanded);
	const expanded = [
		...view.expanded.filter((value) => !toggled.has(value)),
		...[...toggled].filter((value) => !defaults.has(value)),
	];
	return { ...view, expanded, rows: sectionRows(visibleTreeRows(view.items, expanded), section) };
}

/** Which section each row is in, rows after the Pinned section's header are pinned until the next top level row */
function sectionRows(
	rows: readonly (TreeRow & { readonly item: EntryTreeNode })[],
	treeSection: EntrySection,
): EntryTreeRow[] {
	let section = treeSection;
	return rows.map((row) => {
		if (row.level === 1) {
			section = row.item.section ?? treeSection;
		}
		return { ...row, section };
	});
}

/** Names of the entries matching the query and the matched positions in their names, keyed by the path of the segment they're in, or `undefined` when the query has nothing to search for */
function searchTree(
	tree: readonly EntryTreeNode[],
	query: string,
): { matches: Set<string>; positions: Map<string, number[]> } | undefined {
	const entries: Entry[] = [];
	const collect = (nodes: readonly EntryTreeNode[]) => {
		for (const node of nodes) {
			if (node.entry) {
				entries.push(node.entry);
			}
			if (node.children) {
				collect(node.children);
			}
		}
	};
	collect(tree);

	const results = searchEntries(entries, query);
	if (!results) {
		return undefined;
	}

	// Groups combine the matches of every entry in them
	const positions = new Map<string, number[]>();
	for (const result of results) {
		const { name } = result.obj;
		for (const index of result[0]!.indexes) {
			const end = name.indexOf('/', index);
			const path = end === -1 ? name : name.slice(0, end);
			let matched = positions.get(path);
			if (!matched) {
				matched = [];
				positions.set(path, matched);
			}
			matched.push(index);
		}
	}

	return { matches: new Set(results.map((result) => result.obj.name)), positions };
}
