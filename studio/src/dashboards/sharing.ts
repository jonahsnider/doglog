// oxlint-disable max-lines -- Sharing, unsharing, and moving dashboards and folders between scopes go together
// Sharing dashboards with everyone connected to the robot, synced by `@/sharing/nt-sync`
import type { RegisteredRouter } from '@tanstack/react-router';
import { LoroDoc } from 'loro-crdt';
import {
	canCloseScope,
	closedStore,
	deleteDashboards,
	docs,
	endPlacement,
	getDashboard,
	getDoc,
	getSharing,
	getSidebarRows,
	idsStore,
	openIdsIn,
	placeItems,
	type SidebarTarget,
	topPlacement,
} from '@/dashboards/dashboards';
import {
	createFolder,
	readTree,
	forgetItems,
	moveOut,
	type Placement,
	setFolderColor,
	setFoldersClosed,
} from '@/dashboards/folders';
import {
	type DashboardSharing,
	copyNotesAndComputed,
	readSharing,
	writeSharing,
} from '@doglog/dashboards/dashboards/doc';
import { deleteDashboardDoc, saveDashboardDoc } from '@/dashboards/saved-doc';
import { cloudReadyStore, currentCloudScope, isCloudScope, requireCloud } from '@/cloud/session';
import { toastManager } from '@/components/toast';
import { focusPane, zoomPane } from '@/dashboards/pane-state';
import { isGuest, requestSharing, sharingScope } from '@/dashboards/scope';
import { canEditDashboards } from '@/embed/options';
import { createId } from '@doglog/dashboards/lib/random-id';

/** How long a deleted shared dashboard is kept, so devices that weren't connected when it was deleted find out */
const deletedLifetime = 30 * 24 * 60 * 60 * 1000;

/** Cloud keeps team dashboards, so only robot-only ones expire */
function isExpired({ scope, deletedAt }: DashboardSharing): boolean {
	return !isGuest(scope) && !isCloudScope(scope) && deletedAt !== undefined && Date.now() - deletedAt > deletedLifetime;
}

/**
 * Dashboards this device sends to others connected to the robot: the shared ones, and ones deleted recently enough that
 * devices which weren't connected still need to find out
 */
export function getSharedDocs(scope: string | undefined): { id: string; doc: LoroDoc }[] {
	if (scope === undefined) {
		return [];
	}
	return idsStore.get().flatMap((id) => {
		const sharing = getSharing(id);
		return sharing.scope === scope && !isExpired(sharing) ? [{ id, doc: getDoc(id).doc }] : [];
	});
}

/** Merge a shared dashboard received from another device. New ones are added to the bottom of the shared dashboards. */
export function receiveSharedDashboard(scope: string, id: string, bytes: Uint8Array): void {
	try {
		const incoming = new LoroDoc();
		incoming.import(bytes);
		const sharing = readSharing(incoming);
		if (isGuest(scope) ? !isCloudScope(sharing.scope) : sharing.scope !== scope) {
			return;
		}
		const known = docs.get(id) ?? (idsStore.get().includes(id) ? getDoc(id) : undefined);
		if (known) {
			if (getSharing(id).scope !== scope || readSharing(known.doc).scope !== sharing.scope) {
				return;
			}
			const before = known.doc.oplogVersion();
			known.doc.import(bytes);
			if (known.doc.oplogVersion().compare(before) !== 0) {
				saveDashboardDoc(id, known.doc);
			}
			return;
		}
		if (!isGuest(scope) && sharing.deletedAt !== undefined) {
			return;
		}
		saveDashboardDoc(id, incoming);
		getDoc(id);
		idsStore.set((ids) => [...ids, id]);
	} catch {
		// Ignore malformed snapshots.
	}
}

/** An address alone cannot tell us which robot should receive dashboards saved by an older Studio. */
export function migrateRobotDashboards() {
	const groups = new Map<string, string[]>();
	for (const id of idsStore.get()) {
		const { scope, deletedAt } = getSharing(id);
		if (scope === undefined || deletedAt !== undefined || !/^\d+(?:\.\d+){3}$/u.test(scope)) {
			continue;
		}
		const group = groups.get(scope) ?? [];
		group.push(id);
		groups.set(scope, group);
	}
	for (const [scope, ids] of groups) {
		const rows = readTree(scope, ids);
		const parents = new Map<string, string>();
		const last = new Map<string | undefined, string | undefined>([[undefined, endPlacement(undefined).afterId]]);
		for (const row of rows) {
			const parentId = row.parentId === undefined ? undefined : parents.get(row.parentId);
			const placement = { parentId, afterId: last.get(parentId) };
			if (row.kind === 'folder') {
				const id = createFolder(undefined, openIdsIn(undefined), placement, row.folder.name);
				setFolderColor(undefined, id, row.folder.color);
				parents.set(row.id, id);
				last.set(parentId, id);
			} else {
				setScope(row.id, undefined, placement);
				last.set(parentId, row.id);
			}
		}
	}
}

/** Sharing with a team publishes to Cloud, see `requireCloud()`, and sharing without one needs a robot to share on */
export function canShareDashboards(): boolean {
	if (currentCloudScope() === undefined && sharingScope() === undefined) {
		requestSharing();
		toastManager.add({ type: 'error', title: 'Connect to a robot to share dashboards' });
		return false;
	}
	return requireCloud(currentCloudScope() !== undefined, 'share dashboards with your team');
}

/** The scope newly shared dashboards go to: the team's Cloud, or the robot when signed out */
export function defaultSharedScope(): string | undefined {
	return currentCloudScope() ?? sharingScope();
}

/**
 * Share dashboards with the signed-in account's team, or everyone connected to the robot when signed out, at the end of
 * the shared dashboards. Returns whether they were shared, see `canShareDashboards()`.
 */
export function shareDashboards(ids: readonly string[]): boolean {
	if (!canShareDashboards()) {
		return false;
	}
	const scope = defaultSharedScope();
	let placement = endPlacement(scope);
	for (const id of ids) {
		setScope(id, scope, placement);
		placement = { parentId: placement.parentId, afterId: id };
	}
	return true;
}

/** Move a dashboard to another scope's tree, keeping its document */
function setScope(id: string, scope: string | undefined, placement: Placement): void {
	const from = getSharing(id).scope;
	const { doc } = getDoc(id);
	writeSharing(doc, { scope });
	doc.commit();
	moveOut(from, openIdsIn(from), [id]);
	placeItems(scope, [id], placement);
}

/**
 * Stop sharing a dashboard: it's deleted for everyone, and replaced on this device by a copy that isn't shared.
 * Returns the copy's ID.
 */
function unshareDashboard(id: string, placement: Placement): string | undefined {
	const dashboard = getDashboard(id);
	if (dashboard?.shared !== true || !requireCloud(isCloudScope(getSharing(id).scope), 'close team dashboards')) {
		return undefined;
	}

	const copyId = createId();
	// Same pane IDs, so the focused and zoomed panes carry over
	const { doc } = getDoc(copyId, { name: dashboard.name, layout: dashboard.layout });
	copyNotesAndComputed(getDoc(id).doc, doc);
	focusPane(copyId, dashboard.focusedPaneId);
	zoomPane(copyId, dashboard.zoomedPaneId);
	idsStore.set((ids) => [...ids, copyId]);
	placeItems(undefined, [copyId], placement);
	deleteDashboards([id]);
	return copyId;
}

/**
 * Whether something in `from` can be moved to `to`: anything can move between this device and a shared scope, and
 * robot-only dashboards can move to the team's Cloud while connected to it, but Cloud dashboards can't move to a robot
 */
export function canMoveBetween(from: string | undefined, to: string | undefined): boolean {
	if (isGuest(from) || isGuest(to)) {
		return from === to;
	}
	return (
		from === to ||
		from === undefined ||
		to === undefined ||
		(!isCloudScope(from) && to === currentCloudScope() && cloudReadyStore.get())
	);
}

/**
 * Move a dashboard to `target`, sharing it, stopping sharing it, or moving it to Cloud to get there.
 * Returns its ID, which changes when it's unshared, see `unshareDashboard()`.
 */
export function placeDashboard(id: string, { scope, placement }: SidebarTarget): string | undefined {
	const dashboard = getDashboard(id);
	if (!dashboard) {
		return undefined;
	}

	const from = getSharing(id).scope;
	if (from === scope) {
		placeItems(scope, [id], placement);
		return id;
	}
	if (!canMoveBetween(from, scope) || (from !== undefined && !canCloseScope(from))) {
		return id;
	}
	if (scope === undefined) {
		return unshareDashboard(id, placement) ?? id;
	}
	if (!requireCloud(isCloudScope(scope), 'share dashboards with your team')) {
		return id;
	}
	if (from !== undefined && isCloudScope(scope)) {
		// Keep a robot tombstone so peers that missed the move cannot resurrect the old dashboard.
		const copyId = createId();
		saveDashboardDoc(copyId, getDoc(id).doc);
		idsStore.set((ids) => [...ids, copyId]);
		setScope(copyId, scope, placement);
		const { doc } = getDoc(id);
		writeSharing(doc, { scope: from, deletedAt: Date.now() });
		doc.commit();
		moveOut(from, openIdsIn(from), [id]);
		return copyId;
	}
	setScope(id, scope, placement);
	return id;
}

/** Keeps showing a dashboard that's shown, since stopping sharing replaces it with a copy */
function keepShowing(router: RegisteredRouter, id: string, placedId: string | undefined): void {
	const shown = router.state.matches.some(
		(match) => match.routeId === '/dashboards/$dashboardId' && match.params.dashboardId === id,
	);
	if (shown && placedId !== undefined && placedId !== id) {
		void router.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: placedId }, replace: true });
	}
}

/**
 * Move dashboards to `target` in order, see `placeDashboard()`. Without a target, they're shared at the end of the shared
 * dashboards, or stop being shared at the top of the others. Returns their IDs.
 */
export function moveDashboards(
	router: RegisteredRouter | undefined,
	ids: readonly string[],
	shared: boolean,
	target?: SidebarTarget,
): (string | undefined)[] {
	const scope = target ? target.scope : shared ? defaultSharedScope() : undefined;
	if (!canEditDashboards() || (scope === undefined && shared && !canShareDashboards())) {
		return [...ids];
	}
	let placement = target?.placement ?? (shared ? endPlacement(scope) : topPlacement);
	return ids.map((id) => {
		const placedId = placeDashboard(id, { scope, placement });
		if (router) {
			keepShowing(router, id, placedId);
		}
		if (placedId !== undefined && getSharing(placedId).scope === scope) {
			placement = { parentId: placement.parentId, afterId: placedId };
		}
		return placedId;
	});
}

/** Share a dashboard or stop sharing it, see `moveDashboards()`. Returns its ID. */
export function moveDashboardToSection(
	router: RegisteredRouter,
	id: string,
	shared: boolean,
	target?: SidebarTarget,
): string | undefined {
	return moveDashboards(router, [id], shared, target)[0];
}

/**
 * Move a folder and everything in it to `target`. Moving it to another scope makes a folder there with the same name and
 * moves its contents into it, keeping their folders and order. Shared folders left behind are closed for everyone.
 * Returns its ID there, or `undefined` if it couldn't be moved.
 */
export function moveFolder(
	router: RegisteredRouter | undefined,
	id: string,
	from: string | undefined,
	{ scope, placement }: SidebarTarget,
): string | undefined {
	if (!canEditDashboards()) {
		return undefined;
	}
	if (from === scope) {
		placeItems(scope, [id], placement);
		return id;
	}
	if (
		!canMoveBetween(from, scope) ||
		!canCloseScope(from) ||
		(scope !== undefined && !canShareDashboards()) ||
		!requireCloud(isCloudScope(from) || isCloudScope(scope), 'move team folders')
	) {
		return undefined;
	}
	return copyFolder(router, id, from, scope, placement);
}

function copyFolder(
	router: RegisteredRouter | undefined,
	id: string,
	from: string | undefined,
	to: string | undefined,
	placement: Placement,
): string | undefined {
	const { local, shared } = getSidebarRows();
	const rows = (from === undefined ? local : shared).filter((row) => row.scope === from);
	const row = rows.find((other) => other.id === id);
	if (row?.kind !== 'folder') {
		return undefined;
	}

	const copyId = createFolder(to, openIdsIn(to), placement, row.folder.name);
	setFolderColor(to, copyId, row.folder.color);
	let after: string | undefined;
	for (const child of rows.filter((other) => other.parentId === id)) {
		const childPlacement = { parentId: copyId, afterId: after };
		const placed =
			child.kind === 'folder'
				? copyFolder(router, child.id, from, to, childPlacement)
				: moveDashboards(router, [child.id], to !== undefined, { scope: to, placement: childPlacement })[0];
		after = placed ?? after;
	}
	if (from === undefined) {
		forgetItems(undefined, new Set([id]));
	} else {
		setFoldersClosed(from, openIdsIn(from), [id], Date.now());
	}
	return copyId;
}

/** Forget shared dashboards that were deleted long enough ago, call once when the app starts */
export function removeExpired(): void {
	const expired = new Set(idsStore.get().filter((id) => isExpired(getSharing(id))));
	if (expired.size === 0) {
		return;
	}

	for (const scope of new Set([...expired].map((id) => getSharing(id).scope))) {
		forgetItems(scope, expired);
	}
	for (const id of expired) {
		deleteDashboardDoc(id);
		docs.delete(id);
		focusPane(id, undefined);
		zoomPane(id, undefined);
	}
	closedStore.set((groups) =>
		groups.map((group) => group.filter(({ id }) => !expired.has(id))).filter((group) => group.length > 0),
	);
	idsStore.set((ids) => ids.filter((id) => !expired.has(id)));
}
