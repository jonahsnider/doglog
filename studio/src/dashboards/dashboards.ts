import { migrateTuningDashboard } from '@/dashboards/migrate-tuning';
import { toastManager } from '@/components/toast';
// oxlint-disable max-lines -- Dashboards and the functions that change them, which embeds can lock, are kept together
import { replaceEqualDeep } from '@tanstack/react-query';
import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import * as z from 'zod';
import {
	type DashboardContents,
	type DashboardSharing,
	copyNotesAndComputed,
	readDashboardDoc,
	readSharing,
	setDashboardLocked,
	writeDashboardDoc,
	writeSharing,
} from '@doglog/dashboards/dashboards/doc';
import { type DashboardDoc, deleteDashboardDoc, loadDashboardDoc } from '@/dashboards/saved-doc';
import { changesLockedParts, DashboardLockedError } from '@doglog/dashboards/dashboards/lock';
import { cloudReadyStore, cloudSessionStore, currentCloudScope, isCloudScope, requireCloud } from '@/cloud/session';
import {
	collapsedFoldersStore,
	folderContents,
	foldersEmptiedBy,
	forgetItems,
	keepPlaces,
	moveItems,
	type Placement,
	readTree,
	setFoldersClosed,
	type TreeRow,
	treesChangedStore,
	visibleRows,
} from '@/dashboards/folders';
import {
	guestScope,
	liveLink,
	connectedRobot,
	robotLinks,
	robotAddresses,
	verifiedLink,
	bridgeScope,
	wireId,
	isGuest,
	isShown,
	sharingScope,
} from '@/dashboards/scope';
import { embedded } from '@/embed/mode';
import { canEditDashboards } from '@/embed/options';
import { createPersistedAtom } from '@/lib/persisted-store';
import { createId } from '@doglog/dashboards/lib/random-id';
import { focusedPanesStore, focusPane, zoomedPanesStore, zoomPane } from '@/dashboards/pane-state';
import { type PaneNode, paneIds, panes } from '@doglog/dashboards/panes/layout';
import { restoreLayout, snapshotLayout } from '@doglog/dashboards/panes/layout-snapshot';
import { settingsStore } from '@/settings';

export type Dashboard = DashboardContents & {
	id: string;
	/** Whether it's shared with the team in Cloud or everyone connected to the robot, see `shareDashboards()` */
	shared: boolean;
	/** The pane the user last interacted with, use `getFocusedPane()` since it can be outdated */
	focusedPaneId?: string | undefined;
	/** The pane filling the dashboard while the others are hidden, use `getZoomedPane()` since it can be outdated */
	zoomedPaneId?: string | undefined;
};

/**
 * Cloud's Worker loads this module for agent commands, and Workers can't make random values while modules load, so
 * outside a window it starts with no dashboards and reads nothing until something changes, see `cloud/worker/agent`.
 */
const inWindow = typeof window !== 'undefined';

/**
 * IDs of the dashboards on this device, first launch starts with one empty dashboard, and embeds with the host page's.
 * Their order comes from the folder trees, see `@/dashboards/folders`. Includes shared dashboards that aren't shown: ones
 * shared on another robot, and ones deleted by someone, which this device keeps sending to others for a while.
 */
export const idsStore = createPersistedAtom(
	'dashboard-ids',
	z.array(z.string()),
	embedded || STUDIO_SYSTEMCORE || !inWindow ? [] : [createId()],
);

/** Splitting, closing, or moving panes restores the zoomed pane's dashboard */
function restoreIfPanesChanged(id: string, before: PaneNode, after: PaneNode): void {
	if (paneIds(before).join(',') !== paneIds(after).join(',')) {
		zoomPane(id, undefined);
	}
}

type LoadedDashboard = DashboardDoc & {
	/** Read from its document, cleared when it changes */
	dashboard?: Dashboard | undefined;
	sharing?: DashboardSharing | undefined;
};

/** Every dashboard loaded by this window, closed ones are kept for their undo history */
export const docs = new Map<string, LoadedDashboard>();

/** `initial` is the contents of a dashboard that was never saved */
export function getDoc(id: string, initial?: DashboardContents): LoadedDashboard {
	let entry = docs.get(id);
	if (!entry) {
		// Undo steps are committed before the focus changes, so they save the pane that was focused before them
		const loaded: LoadedDashboard = loadDashboardDoc(id, () => focusedPanesStore.get()[id], initial);
		loaded.doc.subscribe(() => {
			loaded.dashboard = undefined;
			loaded.sharing = undefined;
			refresh();
		});
		docs.set(id, loaded);
		entry = loaded;
	}
	return entry;
}

function readDashboard(id: string): Dashboard {
	const entry = getDoc(id);
	const focusedPaneId = focusedPanesStore.get()[id];
	const zoomedPaneId = zoomedPanesStore.get()[id];
	if (
		!entry.dashboard ||
		entry.dashboard.focusedPaneId !== focusedPaneId ||
		entry.dashboard.zoomedPaneId !== zoomedPaneId
	) {
		// Keeps the same layout when only the focus or zoom changed
		const { name, layout, locked } = entry.dashboard ?? readDashboardDoc(entry.doc);
		// Reading a document recreates every widget. Keep unchanged widgets by pane ID even when a split
		// moves them, so graphs keep their plots and only resize them.
		const previous = entry.dashboard ? undefined : getDashboard(id);
		if (previous) {
			const widgets = new Map(panes(previous.layout).map((pane) => [pane.id, pane.widget]));
			for (const pane of panes(layout)) {
				if (pane.widget) {
					pane.widget = replaceEqualDeep(widgets.get(pane.id), pane.widget);
				}
			}
		}
		const shared = getSharing(id).scope !== undefined;
		entry.dashboard = { id, name, layout, locked, shared, focusedPaneId, zoomedPaneId };
	}
	return entry.dashboard;
}

export function getSharing(id: string): DashboardSharing {
	const entry = getDoc(id);
	if (!entry.sharing) {
		entry.sharing = readSharing(entry.doc);
		if (id.startsWith('guest:')) {
			entry.sharing = { ...entry.sharing, scope: id.slice(0, id.lastIndexOf(':')) };
		}
	}
	return entry.sharing;
}

/** A row of the sidebar, in the folder tree of `scope` */
export type SidebarRow = TreeRow & { scope: string | undefined };

/** Where moved or added dashboards and folders go in the sidebar */
export type SidebarTarget = { scope: string | undefined; placement: Placement };

/** The scopes of the Shared section's trees, Cloud's first */
function sharedScopes(): string[] {
	return [...new Set([currentCloudScope(), guestScope(), sharingScope()])].filter((scope) => scope !== undefined);
}

/** The shown dashboards with `scope`, in no particular order */
export function openIdsIn(scope: string | undefined): string[] {
	return idsStore.get().filter((id) => {
		const sharing = getSharing(id);
		return sharing.scope === scope && isShown(sharing);
	});
}

/** The rows of the sidebar's two sections, in order with every folder expanded */
const rowsStore = createAtom<{ local: SidebarRow[]; shared: SidebarRow[] }>({ local: [], shared: [] });
/** Dashboards in sidebar order, shared ones first */
const store = createAtom<Dashboard[]>([]);
/** The dashboards shown in the sidebar, outside collapsed folders, in order */
const visibleStore = createAtom<Dashboard[]>([]);

function readRows(scope: string | undefined): SidebarRow[] {
	// Widgets in an extension's frame are given what they show, and have no dashboards of their own
	if (import.meta.env.VITE_DOGLOG_WIDGETS === '1' || (isGuest(scope) && bridgeScope() !== undefined)) {
		return [];
	}
	return readTree(scope, openIdsIn(scope)).map((row) => Object.assign(row, { scope }));
}

function rowDashboards(rows: readonly SidebarRow[]): Dashboard[] {
	return rows.flatMap((row) => (row.kind === 'dashboard' ? [readDashboard(row.id)] : []));
}

function refresh(): void {
	const guest = guestScope();
	const cloud = currentCloudScope();
	const shared = sharedScopes().flatMap((scope) => readRows(scope));
	// On the robot without Cloud, edit the exposed collection and keep unpublished team changes private.
	const copies = new Set<string>();
	if (guest !== undefined && cloud !== undefined && bridgeScope() === undefined) {
		for (const id of idsStore.get()) {
			if (id.startsWith(`${guest}:`) && readSharing(getDoc(id).doc).scope === cloud) {
				copies.add(wireId(id));
			}
		}
	}
	let listed = shared;
	if (copies.size > 0) {
		if (connectedRobot.get() === undefined) {
			listed = shared.filter((row) => row.scope !== guest);
		} else {
			listed = shared
				.filter((row) => row.scope !== cloud || (row.kind === 'dashboard' && !copies.has(row.id)))
				.map((row) => (row.scope === cloud ? Object.assign(row, { parentId: undefined, depth: 0 }) : row));
		}
	}
	const rows = { local: readRows(undefined), shared: listed };
	const all = [...rows.shared, ...rows.local];
	rowsStore.set(rows);
	store.set(rowDashboards(all));
	visibleStore.set(rowDashboards(visibleRows(all, new Set(collapsedFoldersStore.get()))));
}

if (inWindow) {
	const tuning = migrateTuningDashboard();
	if (tuning !== undefined) {
		idsStore.set((ids) => [...ids, tuning]);
	}
	refresh();
}
idsStore.subscribe(refresh);
treesChangedStore.subscribe(refresh);
collapsedFoldersStore.subscribe(refresh);
settingsStore.subscribe(refresh);
cloudSessionStore.subscribe(refresh);
cloudReadyStore.subscribe(refresh);
robotAddresses.subscribe(refresh);
robotLinks.subscribe(refresh);
liveLink.subscribe(refresh);
verifiedLink.subscribe(refresh);
connectedRobot.subscribe(refresh);
focusedPanesStore.subscribe(refresh);
zoomedPanesStore.subscribe(refresh);

export function useSidebarRows(): { local: SidebarRow[]; shared: SidebarRow[] } {
	return useSelector(rowsStore);
}

export function getSidebarRows(): { local: SidebarRow[]; shared: SidebarRow[] } {
	return rowsStore.get();
}

/** Dashboards outside collapsed folders, which ⌘1-⌘9 switch to */
export function useVisibleDashboards(): Dashboard[] {
	return useSelector(visibleStore);
}

export function getVisibleDashboards(): Dashboard[] {
	return visibleStore.get();
}

/** Move dashboards and folders in their scope's tree, in order */
export function placeItems(scope: string | undefined, ids: readonly string[], placement: Placement): void {
	moveItems(scope, openIdsIn(scope), ids, placement);
}

/** The top of a scope's tree */
export const topPlacement: Placement = { parentId: undefined, afterId: undefined };

/** The end of a scope's top level */
export function endPlacement(scope: string | undefined): Placement {
	const rows = scope === undefined ? rowsStore.get().local : rowsStore.get().shared;
	const last = rows.findLast((row) => row.scope === scope && row.depth === 0);
	return { parentId: undefined, afterId: last?.id };
}

export function useDashboards(): Dashboard[] {
	return useSelector(store);
}

export function getDashboards(): Dashboard[] {
	return store.get();
}

export function getDashboard(id: string): Dashboard | undefined {
	return store.get().find((dashboard) => dashboard.id === id);
}

/** Called whenever a dashboard or the list changes, including dashboards that aren't shown */
export function subscribeDashboards(listener: () => void): () => void {
	const subscription = store.subscribe(listener);
	return () => subscription.unsubscribe();
}

/** Create a dashboard at the top or bottom of the dashboards on this device, empty or with `contents` */
export function createDashboard(position: 'top' | 'bottom' = 'top', contents?: DashboardContents): Dashboard {
	const id = createId();
	// Saves its document before its ID, so other windows find it
	getDoc(id, contents);
	const dashboard = readDashboard(id);
	const placement = position === 'top' ? topPlacement : endPlacement(undefined);
	idsStore.set((ids) => [...ids, id]);
	placeItems(undefined, [id], placement);
	return dashboard;
}

/** Copy dashboards, each copy goes right below its original. Returns the copies' IDs. */
export function duplicateDashboards(ids: readonly string[]): string[] {
	if (!canEditDashboards()) {
		return [];
	}
	const copies = new Map<string, string>();
	for (const id of ids) {
		const dashboard = getDashboard(id);
		if (dashboard) {
			const copyId = createId();
			// Saves its document before its ID, so other windows find it
			const { doc } = getDoc(copyId, { name: dashboard.name, layout: restoreLayout(snapshotLayout(dashboard.layout)) });
			copyNotesAndComputed(getDoc(id).doc, doc);
			copies.set(id, copyId);
		}
	}
	idsStore.set((openIds) => [...openIds, ...copies.values()]);
	// Copies aren't shared, so copies of shared dashboards go to the top of the others
	const localRows = new Map(rowsStore.get().local.map((row) => [row.id, row]));
	for (const [id, copyId] of copies) {
		const row = localRows.get(id);
		placeItems(undefined, [copyId], row ? { parentId: row.parentId, afterId: id } : topPlacement);
	}
	return [...copies.values()];
}

/**
 * Change a dashboard, its contents changing is an undo step.
 * Throws a `DashboardLockedError` for a change a locked dashboard doesn't allow, see `changesLockedParts()`.
 */
export function updateDashboard(id: string, update: (dashboard: Dashboard) => Dashboard): void {
	const dashboard = getDashboard(id);
	const updated = dashboard && update(dashboard);
	// An embed's host can keep dashboards from changing, see the embedding spec
	if (!dashboard || !updated || !canEditDashboards()) {
		return;
	}
	if (dashboard.locked === true && changesLockedParts(dashboard, updated)) {
		throw new DashboardLockedError();
	}
	const { doc } = getDoc(id);
	writeDashboardDoc(doc, updated);
	doc.commit();
	focusPane(id, updated.focusedPaneId);
	restoreIfPanesChanged(id, dashboard.layout, updated.layout);
}

/** Go back to the dashboard's state from before its last edit, including which pane was focused */
export function undoDashboard(id: string): void {
	travel(id, 'undo');
}

export function redoDashboard(id: string): void {
	travel(id, 'redo');
}

/** Undo can't change a locked dashboard, its history is kept for once it's unlocked */
function travel(id: string, direction: 'undo' | 'redo'): void {
	if (!canEditDashboards()) {
		return;
	}
	if (getDashboard(id)?.locked === true) {
		throw new DashboardLockedError();
	}
	const { doc } = getDoc(id);
	const before = readDashboardDoc(doc).layout;
	const restored = getDoc(id).travel(direction);
	if (restored !== false) {
		focusPane(id, restored.focusedPaneId);
		restoreIfPanesChanged(id, before, readDashboardDoc(doc).layout);
	}
}

/** Lock or unlock dashboards for everyone they're shared with, which isn't an undo step */
export function lockDashboards(ids: readonly string[], locked: boolean): void {
	if (!canEditDashboards()) {
		return;
	}
	for (const id of ids) {
		if (getDashboard(id)) {
			setDashboardLocked(getDoc(id).doc, locked);
		}
	}
}

/** A blank name goes back to suggesting one from the dashboard's contents */
export function renameDashboard(id: string, name: string): void {
	const trimmed = name.trim();
	updateDashboard(id, (dashboard) => ({ ...dashboard, name: trimmed === '' ? undefined : trimmed }));
}

const closedSchema = z
	.array(z.array(z.object({ id: z.string(), folder: z.object({ scope: z.string().optional() }).optional() })))
	.catch([]);

type ClosedItem = z.infer<typeof closedSchema>[number][number];

/** Groups of dashboards and folders that were closed together, oldest first, for reopening them like closed browser tabs */
export const closedStore = createPersistedAtom('closed-dashboard-ids', closedSchema, []);
const closedLimit = 25;

export function deleteDashboard(id: string): void {
	deleteDashboards([id]);
}

function setDeletedAt(id: string, deletedAt: number | undefined): void {
	const { doc } = getDoc(id);
	writeSharing(doc, { ...readSharing(doc), deletedAt });
	doc.commit();
}

/** Whether dashboards can be closed, telling the user why not */
export function canCloseScope(scope: string | undefined) {
	if (scope === undefined) {
		return true;
	}
	if (isCloudScope(scope)) {
		return requireCloud(true, 'close team dashboards');
	}
	if (connectedRobot.get() !== undefined && (scope === sharingScope() || scope === guestScope())) {
		return true;
	}
	toastManager.add({ type: 'warning', title: 'Connect to the robot to close shared dashboards' });
	return false;
}
export function canDeleteDashboards(ids: readonly string[]): boolean {
	return canEditDashboards() && ids.every((id) => canCloseScope(getSharing(id).scope));
}

/**
 * Close dashboards, they can be brought back with `reopenClosedDashboards()`.
 * Shared dashboards are deleted for everyone, and stay in the list hidden so this device keeps telling others.
 */
export function deleteDashboards(ids: readonly string[]): void {
	closeItems(ids, []);
}

/** Close folders and everything in them together, see `closeItems()` */
export function closeFolders(scope: string | undefined, ids: readonly string[]): void {
	const open = new Set(openIdsIn(scope));
	const contents = ids.map((id) => folderContents(scope, id));
	closeItems(
		contents.flatMap(({ dashboards }) => dashboards.filter((id) => open.has(id))),
		[...new Set([...ids, ...contents.flatMap(({ folders }) => folders)])].map((id) => ({ id, scope })),
	);
}

/**
 * Close dashboards and folders together. Their places in the folder trees are kept, so reopening puts them back where
 * they were, in the folders they were in.
 */
export function closeItems(
	ids: readonly string[],
	folders: readonly { id: string; scope: string | undefined }[],
): void {
	const shown = new Set(store.get().map((dashboard) => dashboard.id));
	const closing = [...new Set(ids)].filter((id) => shown.has(id));
	if (!canDeleteDashboards(closing) || !folders.every(({ scope }) => canCloseScope(scope))) {
		return;
	}
	if (closing.length === 0 && folders.length === 0) {
		return;
	}

	const scopes = new Set([...closing.map((id) => getSharing(id).scope), ...folders.map(({ scope }) => scope)]);
	const closedFolders = [...folders];
	for (const scope of scopes) {
		const given = folders.filter((folder) => folder.scope === scope).map(({ id }) => id);
		// Folders left showing nothing close with them, like a browser's tab groups
		const emptied = foldersEmptiedBy(scope, openIdsIn(scope), [
			...closing.filter((id) => getSharing(id).scope === scope),
			...given,
		]);
		closedFolders.push(...emptied.map((id) => ({ id, scope })));
		const scopeFolders = [...given, ...emptied];
		if (scopeFolders.length > 0) {
			setFoldersClosed(scope, openIdsIn(scope), scopeFolders, Date.now());
		} else {
			keepPlaces(scope, openIdsIn(scope));
		}
	}

	const group: ClosedItem[] = [
		...closing.map((id) => ({ id })),
		...closedFolders.map(({ id, scope }) => ({ id, folder: { scope } })),
	];
	const groups = [...closedStore.get(), group];
	// Dashboards too old to reopen are deleted, shared ones once others had time to find out, see `removeExpired()`
	const expired = groups.slice(0, -closedLimit).flat();
	const forgotten = new Set<string>();
	for (const { id, folder } of expired) {
		if (folder ? folder.scope === undefined : getSharing(id).scope === undefined) {
			forgotten.add(id);
			if (!folder) {
				deleteDashboardDoc(id);
				focusPane(id, undefined);
			}
		}
	}
	forgetItems(undefined, forgotten);
	closedStore.set(groups.slice(-closedLimit));
	const shared = new Set(closing.filter((id) => getSharing(id).scope !== undefined));
	for (const id of shared) {
		setDeletedAt(id, Date.now());
	}
	const removed = new Set(closing.filter((id) => !shared.has(id)));
	idsStore.set((openIds) => openIds.filter((id) => !removed.has(id)));
}

/** Put the most recently closed dashboards and folders back where they were, returns the first dashboard */
export function reopenClosedDashboards(): Dashboard | undefined {
	const closed = closedStore.get().at(-1);
	if (!closed || !canEditDashboards()) {
		return undefined;
	}

	closedStore.set((groups) => groups.slice(0, -1));
	const dashboards = closed.filter(({ folder }) => !folder).map(({ id }) => id);
	idsStore.set((ids) => {
		const open = new Set(ids);
		return [...ids, ...dashboards.filter((id) => !open.has(id))];
	});
	// Brings them back for everyone
	for (const id of dashboards) {
		if (getSharing(id).deletedAt !== undefined) {
			setDeletedAt(id, undefined);
		}
	}
	const folderScopes = new Set(closed.flatMap(({ folder }) => (folder ? [folder.scope] : [])));
	for (const scope of folderScopes) {
		const ids = closed.filter(({ folder }) => folder !== undefined && folder.scope === scope).map(({ id }) => id);
		setFoldersClosed(scope, openIdsIn(scope), ids, undefined);
	}
	return dashboards[0] === undefined ? undefined : getDashboard(dashboards[0]);
}
