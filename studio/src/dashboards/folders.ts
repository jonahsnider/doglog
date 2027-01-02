// oxlint-disable max-lines -- Reading, editing, and dropping into the folder trees share their node helpers
// The order and folders of each part of the sidebar, kept in a Loro tree per scope: dashboards only on this device,
// ones shared with the team in Cloud, and ones shared on a robot. A shared scope's tree syncs like its dashboards, see
// `@/cloud/cloud-sync` and `@/sharing/nt-sync`. Which dashboards exist is kept by `idsStore`, the tree only orders them.
import { localId, wireId } from './scope';
import { createAtom } from '@tanstack/store';
import type { LoroDoc, LoroTree, LoroTreeNode } from 'loro-crdt';
import * as z from 'zod';
import { createPersistedAtom, createPersistedDoc, removeStorage, saveDoc } from '@/lib/persisted-store';
import { createId } from '@doglog/dashboards/lib/random-id';

/** A folder in the sidebar. `scope` is the tree it's in, `undefined` for folders only on this device. */
/** `color` is a chart series color's index, so each viewer sees it in their palette */
type Folder = { id: string; name: string; color: number | undefined; scope: string | undefined };

/**
 * A row of a part of the sidebar, in order with every folder expanded. `parentId` is the folder it's shown in.
 * Open items in a closed folder are shown where that folder was, so they can't be lost when one person moves something
 * into a folder while another closes it.
 */
export type TreeRow =
	| { kind: 'folder'; folder: Folder; id: string; depth: number; parentId: string | undefined }
	| { kind: 'dashboard'; id: string; depth: number; parentId: string | undefined };

/** Where moved items go: at the top of `parentId` (the top level when `undefined`), or right after `afterId` in it */
export type Placement = { parentId: string | undefined; afterId: string | undefined };

const newFolderName = 'New folder';

/**
 * The ID a shared scope's tree syncs under, in place of a dashboard's. Dashboard IDs are 16 letters and digits, so it
 * can't be one. A team's includes its ID, so devices that switch teams keep each team's sync state apart.
 */
export function treeSyncId(teamId?: string): string {
	return teamId === undefined ? 'sidebar' : `sidebar:${teamId}`;
}

const docs = new Map<string, LoroDoc>();
/** Changes whenever a tree does, including changes from other windows and devices */
export const treesChangedStore = createAtom(0);

function storageKey(scope: string | undefined): string {
	return scope === undefined ? 'sidebar' : `sidebar:${scope}`;
}

/** The document of a scope's tree, saved on the device and merged with other windows' changes */
export function getTreeDoc(scope: string | undefined): LoroDoc {
	const key = storageKey(scope);
	let doc = docs.get(key);
	if (!doc) {
		doc = createPersistedDoc(key);
		const created = doc;
		created.subscribe(() => {
			// Ignores a document replaced by `resetTree()`
			if (docs.get(key) === created) {
				treesChangedStore.set((count) => count + 1);
			}
		});
		docs.set(key, doc);
	}
	return doc;
}

/** Merge a scope's tree received from another device */
export function importTree(scope: string | undefined, bytes: Uint8Array): void {
	const doc = getTreeDoc(scope);
	const before = doc.oplogVersion();
	try {
		doc.import(bytes);
	} catch {
		// Not a tree, ex. sent by a newer version
		return;
	}
	if (doc.oplogVersion().compare(before) !== 0) {
		saveTree(scope);
	}
}

/** Save a tree that received changes from other devices, since only local changes are saved automatically */
export function saveTree(scope: string | undefined): void {
	saveDoc(storageKey(scope), getTreeDoc(scope));
}

/** Forget this device's copy of a scope's tree, ex. edits that can't be uploaded to Cloud */
export function resetTree(scope: string | undefined): void {
	const key = storageKey(scope);
	removeStorage(key);
	docs.delete(key);
	treesChangedStore.set((count) => count + 1);
}

function getTree(scope: string | undefined): LoroTree {
	return getTreeDoc(scope).getTree('sidebar');
}

function children(tree: LoroTree, node: LoroTreeNode | undefined): LoroTreeNode[] {
	return (node ? node.children() : tree.roots()) ?? [];
}

/** Every node, parents before their children and in order */
function* walk(nodes: readonly LoroTreeNode[]): Generator<LoroTreeNode> {
	for (const node of nodes) {
		yield node;
		yield* walk(node.children() ?? []);
	}
}

function itemId(node: LoroTreeNode): string | undefined {
	const id = node.data.get('id');
	return typeof id === 'string' ? id : undefined;
}

function isFolder(node: LoroTreeNode): boolean {
	return node.data.get('kind') === 'folder';
}

function isClosed(node: LoroTreeNode): boolean {
	return typeof node.data.get('closedAt') === 'number';
}

/** An item's node, the first one if peers added it at once */
function findNode(tree: LoroTree, id: string): LoroTreeNode | undefined {
	for (const node of walk(tree.roots())) {
		if (itemId(node) === id) {
			return node;
		}
	}
	return undefined;
}

/**
 * The rows of a scope's part of the sidebar, with the dashboards in `openIds`. Every one of them is listed once, and
 * the ones without a place in the tree yet are added to the end in their order.
 */
export function readTree(scope: string | undefined, openIds: readonly string[]): TreeRow[] {
	const open = new Set(openIds);
	const seen = new Set<string>();
	const rows: TreeRow[] = [];
	const visit = (nodes: readonly LoroTreeNode[], depth: number, parentId: string | undefined) => {
		for (const node of nodes) {
			const raw = itemId(node);
			const id = raw === undefined || isFolder(node) ? raw : localId(scope, raw);
			if (id === undefined || seen.has(id)) {
				continue;
			}
			if (isFolder(node)) {
				seen.add(id);
				if (isClosed(node)) {
					visit(node.children() ?? [], depth, parentId);
					continue;
				}
				const name = node.data.get('name');
				const color = node.data.get('color');
				const folder = {
					id,
					name: typeof name === 'string' ? name : newFolderName,
					color: typeof color === 'number' ? color : undefined,
					scope,
				};
				rows.push({ kind: 'folder', folder, id, depth, parentId });
				visit(node.children() ?? [], depth + 1, id);
			} else if (open.has(id)) {
				seen.add(id);
				rows.push({ kind: 'dashboard', id, depth, parentId });
			}
		}
	};
	visit(getTree(scope).roots(), 0, undefined);
	for (const id of openIds) {
		if (!seen.has(id)) {
			rows.push({ kind: 'dashboard', id, depth: 0, parentId: undefined });
		}
	}
	return rows;
}

/**
 * Give every open dashboard a node where it's shown, so it can be moved, and remove the extra nodes of dashboards that
 * several peers added at once. Doesn't commit.
 */
function ensureNodes(tree: LoroTree, openIds: readonly string[]): void {
	const found = new Set<string>();
	// Collected first, since deleting nodes while walking them would skip some
	for (const node of Array.from(walk(tree.roots()))) {
		const id = itemId(node);
		if (id === undefined || isFolder(node)) {
			continue;
		}
		if (found.has(id)) {
			tree.delete(node.id);
		} else {
			found.add(id);
		}
	}
	for (const id of openIds) {
		if (!found.has(id)) {
			setItem(tree.createNode(), 'dashboard', id);
		}
	}
}

function setItem(node: LoroTreeNode, kind: 'folder' | 'dashboard', id: string): void {
	node.data.set('kind', kind);
	node.data.set('id', id);
}

/** The node at `parent`'s level holding `node`: itself, or the closed folder it's shown in place of */
function anchorIn(node: LoroTreeNode, parent: LoroTreeNode | undefined): LoroTreeNode {
	let anchor = node;
	for (let up = anchor.parent(); up && up.id !== parent?.id; up = anchor.parent()) {
		anchor = up;
	}
	return anchor;
}

/** Move `node` to the top of `parent`, or right after `after` */
function place(tree: LoroTree, node: LoroTreeNode, parent: LoroTreeNode | undefined, after?: LoroTreeNode): void {
	if (after) {
		if (after.id !== node.id) {
			node.moveAfter(after);
		}
		return;
	}
	const first = children(tree, parent).find((child) => child.id !== node.id);
	if (first) {
		node.moveBefore(first);
	} else {
		tree.move(node.id, parent?.id);
	}
}

/** Whether `node` is inside `folder` */
function isInside(node: LoroTreeNode, folder: LoroTreeNode): boolean {
	for (let up = node.parent(); up; up = up.parent()) {
		if (up.id === folder.id) {
			return true;
		}
	}
	return false;
}

/**
 * Whether a folder shows anything: open dashboards, folders that aren't closed, or what closed folders show in their
 * place. Items in `closing` count as closed.
 */
function showsItems(node: LoroTreeNode, open: ReadonlySet<string>, closing: ReadonlySet<string>): boolean {
	return (node.children() ?? []).some((child) => {
		const id = itemId(child) ?? '';
		return isFolder(child)
			? (!isClosed(child) && !closing.has(id)) || showsItems(child, open, closing)
			: open.has(id) && !closing.has(id);
	});
}

/**
 * The open folders around `nodes` that would show nothing, innermost first, like a browser's tab groups. Folders made
 * empty stay until something is moved out of them.
 */
function emptiedFolders(
	nodes: readonly (LoroTreeNode | undefined)[],
	open: ReadonlySet<string>,
	closing: ReadonlySet<string>,
): LoroTreeNode[] {
	const emptied: LoroTreeNode[] = [];
	const gone = new Set(closing);
	for (const node of nodes) {
		for (let folder = node; folder && isFolder(folder) && !isClosed(folder); folder = folder.parent()) {
			const id = itemId(folder) ?? '';
			if (gone.has(id) || showsItems(folder, open, gone)) {
				break;
			}
			gone.add(id);
			emptied.push(folder);
		}
	}
	return emptied;
}

/** Remove folders, whose contents take their place. Doesn't commit. */
function removeFolders(tree: LoroTree, folders: readonly LoroTreeNode[]): void {
	for (const folder of folders) {
		for (const child of folder.children() ?? []) {
			child.moveBefore(folder);
		}
		tree.delete(folder.id);
	}
}

/**
 * The open folders in a scope's tree that closing `ids`, dashboards and folders, would leave showing nothing, so
 * they're closed with them
 */
export function foldersEmptiedBy(
	scope: string | undefined,
	openIds: readonly string[],
	ids: readonly string[],
): string[] {
	const tree = getTree(scope);
	const closing = new Set(ids.map((id) => wireId(id)));
	const parents = ids.map((id) => findNode(tree, wireId(id))?.parent());
	return emptiedFolders(parents, new Set(openIds.map((id) => wireId(id))), closing).map(
		(folder) => itemId(folder) ?? '',
	);
}

/**
 * Move dashboards and folders to `placement` in a scope's tree, in order, and remove the folders that leaves showing
 * nothing. `openIds` are the scope's open dashboards, which get nodes first if they don't have one. Moving a folder into
 * itself or a folder inside it does nothing.
 */
export function moveItems(
	scope: string | undefined,
	openIds: readonly string[],
	ids: readonly string[],
	{ parentId, afterId }: Placement,
): void {
	const tree = getTree(scope);
	const open = openIds.map((id) => wireId(id));
	ensureNodes(tree, open);
	const parent = parentId === undefined ? undefined : findNode(tree, parentId);
	const anchorNode = afterId === undefined ? undefined : findNode(tree, wireId(afterId));
	let after = anchorNode && anchorIn(anchorNode, parent);
	const formerParents: (LoroTreeNode | undefined)[] = [];
	for (const key of ids) {
		const id = wireId(key);
		let node = findNode(tree, id);
		if (!node) {
			node = tree.createNode();
			setItem(node, 'dashboard', id);
		}
		if (parent && (node.id === parent.id || isInside(parent, node))) {
			continue;
		}
		formerParents.push(node.parent());
		place(tree, node, parent, after);
		after = node;
	}
	removeFolders(tree, emptiedFolders(formerParents, new Set(open), new Set()));
	getTreeDoc(scope).commit();
}

/** Remove dashboards moved to another scope's tree, and the folders that leaves showing nothing */
export function moveOut(scope: string | undefined, openIds: readonly string[], ids: readonly string[]): void {
	const tree = getTree(scope);
	const nodes = ids.flatMap((id) => findNode(tree, id) ?? []);
	if (nodes.length === 0) {
		return;
	}
	const formerParents = nodes.map((node) => node.parent());
	for (const node of nodes) {
		tree.delete(node.id);
	}
	removeFolders(tree, emptiedFolders(formerParents, new Set(openIds.map((id) => wireId(id))), new Set()));
	getTreeDoc(scope).commit();
}

/** Add a folder at `placement`, returns its ID */
export function createFolder(
	scope: string | undefined,
	openIds: readonly string[],
	placement: Placement,
	name = newFolderName,
): string {
	const tree = getTree(scope);
	const id = createId();
	const node = tree.createNode();
	setItem(node, 'folder', id);
	node.data.set('name', name);
	moveItems(scope, openIds, [id], placement);
	return id;
}

/** A blank name keeps the folder's name */
export function renameFolder(scope: string | undefined, id: string, name: string): void {
	const node = findNode(getTree(scope), id);
	const trimmed = name.trim();
	if (node && trimmed !== '' && node.data.get('name') !== trimmed) {
		node.data.set('name', trimmed);
		getTreeDoc(scope).commit();
	}
}

/** Color a folder with a chart series color, by its index, or `undefined` for none */
export function setFolderColor(scope: string | undefined, id: string, color: number | undefined): void {
	const node = findNode(getTree(scope), id);
	if (!node || node.data.get('color') === color) {
		return;
	}
	if (color === undefined) {
		node.data.delete('color');
	} else {
		node.data.set('color', color);
	}
	getTreeDoc(scope).commit();
}

/** The open folders and dashboard nodes inside a folder, in order */
export function folderContents(scope: string | undefined, id: string): { folders: string[]; dashboards: string[] } {
	const node = findNode(getTree(scope), id);
	const contents = { folders: [] as string[], dashboards: [] as string[] };
	for (const child of walk(node?.children() ?? [])) {
		const childId = itemId(child);
		if (childId === undefined) {
			continue;
		}
		if (!isFolder(child)) {
			contents.dashboards.push(localId(scope, childId));
		} else if (!isClosed(child)) {
			contents.folders.push(childId);
		}
	}
	return contents;
}

/**
 * Close folders, or reopen them with `closedAt` unset. Closed folders keep their place and contents, so reopening puts
 * everything back. `openIds` give the dashboards closed with them nodes first, so they reopen in place too.
 */
export function setFoldersClosed(
	scope: string | undefined,
	openIds: readonly string[],
	ids: readonly string[],
	closedAt: number | undefined,
): void {
	const tree = getTree(scope);
	ensureNodes(
		tree,
		openIds.map((id) => wireId(id)),
	);
	for (const id of ids) {
		const node = findNode(tree, id);
		if (!node) {
			continue;
		}
		if (closedAt === undefined) {
			node.data.delete('closedAt');
		} else {
			node.data.set('closedAt', closedAt);
		}
	}
	getTreeDoc(scope).commit();
}

/** Remove a folder, whose contents take its place, and the folders around it if that leaves them showing nothing */
export function ungroupFolder(scope: string | undefined, openIds: readonly string[], id: string): void {
	const tree = getTree(scope);
	const folder = findNode(tree, id);
	if (!folder) {
		return;
	}
	const parent = folder.parent();
	if (scope === undefined) {
		removeFolders(tree, [folder]);
	} else {
		for (const child of folder.children() ?? []) {
			child.moveBefore(folder);
		}
		// Closed instead of deleted, so what someone else moves into it at the same time isn't deleted with it
		folder.data.set('closedAt', Date.now());
	}
	removeFolders(tree, emptiedFolders([parent], new Set(openIds.map((openId) => wireId(openId))), new Set()));
	getTreeDoc(scope).commit();
}

/** Give a scope's open dashboards nodes where they're shown, before they're closed, so they reopen in place */
export function keepPlaces(scope: string | undefined, openIds: readonly string[]): void {
	ensureNodes(
		getTree(scope),
		openIds.map((id) => wireId(id)),
	);
	getTreeDoc(scope).commit();
}

/** Remove dashboards that are gone for good, and folders, whose contents take their place */
export function forgetItems(scope: string | undefined, ids: ReadonlySet<string>): void {
	const tree = getTree(scope);
	const nodes = [...walk(tree.roots())].filter((node) => ids.has(itemId(node) ?? ''));
	if (nodes.length === 0) {
		return;
	}
	// Dashboards first, so their nodes aren't moved out of folders that are removed
	for (const node of nodes.filter((other) => !isFolder(other))) {
		tree.delete(node.id);
	}
	for (const node of nodes.filter((other) => isFolder(other)).toReversed()) {
		for (const child of node.children() ?? []) {
			child.moveBefore(node);
		}
		tree.delete(node.id);
	}
	getTreeDoc(scope).commit();
}

/** Folders collapsed on this device, by ID */
export const collapsedFoldersStore = createPersistedAtom(
	'collapsed-folders',
	z.array(z.string()).catch([]),
	[] as string[],
);

export function setFolderCollapsed(id: string, collapsed: boolean): void {
	collapsedFoldersStore.set((ids) => {
		const others = ids.filter((other) => other !== id);
		return collapsed ? [...others, id] : others;
	});
}

export function expandFolders(ids: readonly string[]): void {
	const expanded = new Set(ids);
	if (collapsedFoldersStore.get().some((id) => expanded.has(id))) {
		collapsedFoldersStore.set((collapsed) => collapsed.filter((id) => !expanded.has(id)));
	}
}

/** The folders `id` is in, innermost first */
export function folderPath(rows: readonly TreeRow[], id: string): string[] {
	const parents = new Map(rows.map((row) => [row.id, row.parentId]));
	const path: string[] = [];
	for (let parent = parents.get(id); parent !== undefined; parent = parents.get(parent)) {
		path.push(parent);
	}
	return path;
}

/** The rows that are shown: the ones not in a collapsed folder, nor in the folder `hidden`, ex. one being dragged */
export function visibleRows<T extends TreeRow>(
	rows: readonly T[],
	collapsed: ReadonlySet<string>,
	hidden?: string,
): T[] {
	const closedDepths: number[] = [];
	return rows.filter((row) => {
		while (closedDepths.length > 0 && row.depth <= closedDepths.at(-1)!) {
			closedDepths.pop();
		}
		if (closedDepths.length > 0) {
			return false;
		}
		if (row.kind === 'folder' && (collapsed.has(row.id) || row.id === hidden)) {
			closedDepths.push(row.depth);
		}
		return true;
	});
}

/**
 * Where an item dropped at `index` among `rows`, the shown rows without the dragged ones, goes and how far it's
 * indented. It goes `depth` deep when it can: into the expanded folder above it, or out of the folders it'd end.
 */
export function dropPlacement(
	rows: readonly TreeRow[],
	collapsed: ReadonlySet<string>,
	index: number,
	depth: number,
): Placement & { depth: number } {
	const above = rows[index - 1];
	if (!above) {
		return { parentId: undefined, afterId: undefined, depth: 0 };
	}
	const below = rows[index];
	const max = above.kind === 'folder' && !collapsed.has(above.id) ? above.depth + 1 : above.depth;
	const min = Math.min(below?.depth ?? 0, max);
	const placed = Math.min(Math.max(Math.round(depth), min), max);
	if (placed > above.depth) {
		return { parentId: above.id, afterId: undefined, depth: placed };
	}
	// Goes after the row at that depth that `above` is in. Rows between them are all inside it.
	const after = rows.slice(0, index).findLast((row) => row.depth <= placed) ?? above;
	return { parentId: after.parentId, afterId: after.id, depth: placed };
}
