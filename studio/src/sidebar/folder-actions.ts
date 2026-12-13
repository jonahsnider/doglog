import { isGuest } from '@/dashboards/scope';
import type { RegisteredRouter } from '@tanstack/react-router';
import { createAtom } from '@tanstack/store';
import { isCloudScope, requireCloud } from '@/cloud/session';
import { showNewDashboard } from '@/commands/commands';
import { canEditDashboards } from '@/embed/options';
import type { MenuEntry } from '@/components/app-context-menu';
import {
	createDashboard,
	getSidebarRows,
	openIdsIn,
	type SidebarRow,
	type SidebarTarget,
	topPlacement,
} from '@/dashboards/dashboards';
import { createFolder, expandFolders, type Placement } from '@/dashboards/folders';
import {
	canMoveBetween,
	canShareDashboards,
	defaultSharedScope,
	moveDashboards,
	moveFolder,
	placeDashboard,
} from '@/dashboards/sharing';

/** A folder that was just made, whose row starts with its name being edited */
export const renamingFolderStore = createAtom<string | undefined>(undefined);

/** Adding to a Cloud folder publishes to Cloud, which can't be queued. An embed's host can keep dashboards from changing. */
function canPlaceIn(scope: string | undefined): boolean {
	return (
		canEditDashboards() && (scope === undefined || requireCloud(isCloudScope(scope), 'share dashboards with your team'))
	);
}

/** Add a folder at `placement` and start renaming it. Returns its ID. */
export function newFolder(scope: string | undefined, placement: Placement): string | undefined {
	if (!canPlaceIn(scope)) {
		return undefined;
	}
	if (placement.parentId !== undefined) {
		expandFolders([placement.parentId]);
	}
	const id = createFolder(scope, openIdsIn(scope), placement);
	renamingFolderStore.set(id);
	return id;
}

/** Add a folder to the top of the shared dashboards or the others */
export function newSectionFolder(shared: boolean): void {
	if (!shared) {
		newFolder(undefined, topPlacement);
	} else if (canShareDashboards()) {
		newFolder(defaultSharedScope(), topPlacement);
	}
}

/** Add an empty dashboard at `target` and open it */
export function newDashboardIn(router: RegisteredRouter, target: SidebarTarget): void {
	if (isGuest(target.scope) || !canPlaceIn(target.scope)) {
		return;
	}
	const { id } = createDashboard();
	placeDashboard(id, target);
	if (target.placement.parentId !== undefined) {
		expandFolders([target.placement.parentId]);
	}
	void showNewDashboard(router, id);
}

/**
 * Add a folder where the first of `ids` is in the sidebar, move the dashboards into it in sidebar order, and start
 * renaming it
 */
export function newFolderWithDashboards(router: RegisteredRouter, ids: readonly string[]): void {
	const { local, shared } = getSidebarRows();
	const moving = new Set(ids);
	const [first, ...rest] = [...shared, ...local].filter((row) => moving.has(row.id));
	if (!first) {
		return;
	}
	const folderId = newFolder(first.scope, { parentId: first.parentId, afterId: first.id });
	if (folderId !== undefined) {
		moveDashboards(
			router,
			[first, ...rest].map((row) => row.id),
			first.scope !== undefined,
			{ scope: first.scope, placement: { parentId: folderId, afterId: undefined } },
		);
	}
}

/** The rows inside a folder */
export function descendants(rows: readonly SidebarRow[], id: string): string[] {
	const index = rows.findIndex((row) => row.id === id);
	const depth = rows[index]?.depth ?? 0;
	const end = rows.findIndex((row, other) => other > index && row.depth <= depth);
	return rows.slice(index + 1, end === -1 ? undefined : end).map((row) => row.id);
}

/**
 * The Move to submenu of dashboards, or of a folder: the top of Shared and of the other dashboards, each followed by its
 * folders, and for a folder, a new folder. A folder with folders in it is a submenu, which starts with the folder itself
 * since its row only opens it. Moving to the other section shares them or stops sharing them. Where they already are is
 * disabled, and so are folders they can't move to. Dashboards have New folder with dashboards next to it instead, see
 * `newFolderWithDashboards()`.
 */
export function moveToMenu({
	router,
	rows,
	ids,
	kind,
}: {
	router: RegisteredRouter;
	/** The rows of both sections */
	rows: { local: readonly SidebarRow[]; shared: readonly SidebarRow[] };
	ids: readonly string[];
	kind: 'dashboards' | 'folder';
}): MenuEntry {
	const movedIds = new Set(ids);
	const moved = [...rows.shared, ...rows.local].filter((row) => movedIds.has(row.id));
	const [first] = moved;
	const fromShared = first !== undefined && first.scope !== undefined;
	const parents = new Set(moved.map((row) => row.parentId));
	const isIn = (shared: boolean, parentId: string | undefined) =>
		shared === fromShared && parents.size === 1 && parents.has(parentId);
	const sectionRows = fromShared ? rows.shared : rows.local;
	const excluded = new Set(kind === 'folder' && first ? [first.id, ...descendants(sectionRows, first.id)] : []);
	const allowed = (scope: string | undefined) => moved.every((row) => canMoveBetween(row.scope, scope));
	const move = (shared: boolean, target: SidebarTarget) => {
		// Nowhere to share them, which says why
		if (shared && target.scope === undefined) {
			canShareDashboards();
		} else if (kind === 'folder' && first) {
			moveFolder(router, first.id, first.scope, target);
		} else {
			moveDashboards(router, ids, shared, target);
		}
	};
	const section = (shared: boolean): MenuEntry[] => {
		const folders = (shared ? rows.shared : rows.local).filter(
			(row): row is Extract<SidebarRow, { kind: 'folder' }> => row.kind === 'folder' && !excluded.has(row.id),
		);
		const folderEntry = (row: (typeof folders)[number]): MenuEntry => {
			const target = {
				id: row.id,
				label: row.folder.name,
				disabled: isIn(shared, row.id) || !allowed(row.scope),
				onSelect: () => move(shared, { scope: row.scope, placement: { parentId: row.id, afterId: undefined } }),
			};
			const children = folders.filter((other) => other.parentId === row.id);
			return children.length === 0
				? target
				: {
						id: row.id,
						label: row.folder.name,
						items: [target, 'separator', ...children.map((child) => folderEntry(child))],
					};
		};
		// Shared ones stay with the Cloud or robot-only dashboards they're with
		const topScope = shared ? (fromShared ? first.scope : defaultSharedScope()) : undefined;
		return [
			{
				id: shared ? 'shared' : 'dashboards',
				label: shared ? 'Shared' : 'Dashboards',
				disabled: isIn(shared, undefined) || !allowed(topScope),
				onSelect: () => move(shared, { scope: topScope, placement: topPlacement }),
			},
			...folders.filter((row) => row.parentId === undefined).map((row) => folderEntry(row)),
		];
	};

	return {
		label: 'Move to',
		items: [
			...section(true),
			'separator',
			...section(false),
			...(kind === 'folder' && first
				? [
						'separator' as const,
						{
							label: 'New folder',
							onSelect: () => {
								// Made where the folder was, then it's moved into it
								const folderId = newFolder(first.scope, { parentId: first.parentId, afterId: first.id });
								if (folderId !== undefined) {
									move(fromShared, { scope: first.scope, placement: { parentId: folderId, afterId: undefined } });
								}
							},
						},
					]
				: []),
		],
	};
}
