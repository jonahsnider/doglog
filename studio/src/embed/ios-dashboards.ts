// oxlint-disable max-lines -- Every native dashboard action shares the same lookups and saving
// The native apps present Studio's sidebar and pane controls. The original document stays here, including on phones.
import { getDashboardNotes, setDashboardNotes } from '@doglog/dashboards/dashboards/doc';

import {
	balanceLayout,
	closePane,
	createPane,
	findPane,
	panes,
	setPaneWidget,
	type Pane,
	type PaneNode,
} from '@doglog/dashboards/panes/layout';
import { addEntries, changeWidgetKeeping, setBoundEntries, widgetBindings } from '@doglog/dashboards/widgets/bindings';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';

import { canAccessScope, savedDashboardTeam, sharingDestination } from './ios-sharing';
import {
	applyWidgetChanges,
	makeWidget,
	splitWithWidget,
	toggleEntry,
	toggleGroup,
	tuneFolder,
	widgetDiffers,
	type DashboardAction,
} from './native-edits';
import { setComputedEntry } from '@/dashboards/computed';
import * as dashboards from '@/dashboards/dashboards';
import { applyResizes } from '@/panes/layout-dividers';
import { createFolder, folderContents, renameFolder, setFolderColor, ungroupFolder } from '@/dashboards/folders';
import { focusPane } from '@/dashboards/pane-state';
import { getZoomedPane, toggleZoom } from '@/dashboards/panes';
import { isGuest } from '@/dashboards/scope';
import { moveFolder, placeDashboard, shareDashboards } from '@/dashboards/sharing';

/** Create a dashboard with an edit to its empty pane that can be undone, like in an existing one */
function createEdited(edit: (pane: Pane) => PaneNode): string {
	const empty = createPane();
	const layout = edit(empty);
	const { id } = dashboards.createDashboard('top', { layout: empty });
	dashboards.updateDashboard(id, (d) => ({ ...d, layout, focusedPaneId: empty.id }));
	return id;
}

function dashboardsIn(scope: string | undefined, folder: string): string[] {
	return folderContents(scope, folder).dashboards.filter((id) => dashboards.getDashboard(id));
}

export function changeDashboard(input: DashboardAction, team?: string): string | undefined {
	const { id, action, pane, value, entries, parent, after } = input;
	const scope = sharingDestination(team);
	const needsConnection = ['share', 'unshare', 'close', 'create', 'folder', 'folderWith'].includes(action);
	const editTeam = needsConnection ? team : (team ?? savedDashboardTeam());
	if (!canAccessScope(input.scope, editTeam) || !canAccessScope(scope, team)) {
		throw new Error('Reconnect before editing this shared dashboard.');
	}
	const rows = dashboards.getSidebarRows();
	const row = [...rows.local, ...rows.shared].find((item) => item.id === id);
	const destination = input.scope;
	if (action === 'toggleEntry') {
		if (entries.length !== 1) {
			throw new Error('Choose one entry.');
		}
		if (input.checked === undefined || (input.checked && !value) || (!input.checked && !id)) {
			return id || undefined;
		}
		if (!id) {
			return createEdited((empty) => ({ ...empty, widget: makeWidget(value, entries, empty) }));
		}
	}
	const { group = [] } = input;
	if (action === 'toggleGroup' && (group.length === 0 || (!id && input.checked !== true))) {
		return id || undefined;
	}
	if (!id && action === 'toggleGroup') {
		return createEdited((empty) => toggleGroup(empty, empty, group, true).layout);
	}
	if (!id && action === 'tuneFolder') {
		return createEdited((empty) => tuneFolder(empty, empty, value).layout);
	}
	if (
		(action === 'create' || action === 'folder') &&
		parent !== undefined &&
		(row?.kind !== 'folder' || row.id !== parent || row.scope !== destination)
	) {
		throw new Error('This folder is no longer available.');
	}
	const placement = { parentId: parent, afterId: undefined };
	if (action === 'create') {
		if (isGuest(destination)) {
			throw new Error("You can't add dashboards to this robot's team.");
		}
		const layout = createPane();
		const created = dashboards.createDashboard('top', {
			layout: value ? { ...layout, widget: makeWidget(value, entries, layout) } : layout,
		});
		return placeDashboard(created.id, { scope: destination, placement });
	}
	if (action === 'reopen') {
		const last = dashboards.closedStore.get().at(-1);
		if (
			last !== undefined &&
			last.some((item) => {
				const from = item.folder ? item.folder.scope : dashboards.getSharing(item.id).scope;
				return !canAccessScope(from, editTeam);
			})
		) {
			throw new Error('Reconnect to the original team to reopen this dashboard.');
		}
		return dashboards.reopenClosedDashboards()?.id;
	}
	if (action === 'folder') {
		return createFolder(destination, dashboards.openIdsIn(destination), placement, value);
	}
	if (!row || row.scope !== destination) {
		throw new Error('This item is no longer available.');
	}
	if (action === 'move') {
		const siblings = row.scope === undefined ? rows.local : rows.shared;
		if (
			parent !== undefined &&
			(!siblings.some((item) => item.id === parent && item.scope === row.scope && item.kind === 'folder') ||
				parent === id ||
				(row.kind === 'folder' && folderContents(row.scope, id).folders.includes(parent)))
		) {
			throw new Error('Invalid folder.');
		}
		dashboards.placeItems(row.scope, [id], { parentId: parent, afterId: after });
		return undefined;
	}
	if (row.kind === 'folder') {
		if (action === 'share' || action === 'unshare') {
			if (
				(action === 'share' && scope === undefined) ||
				(action === 'share' ? input.target !== scope || row.scope !== undefined : row.scope === undefined)
			) {
				throw new Error('Reconnect to your team before moving this folder.');
			}
			// Stopping sharing replaces the dashboards with copies in the same order
			const shown = dashboardsIn(row.scope, id).indexOf(input.target);
			const moved = moveFolder(undefined, id, row.scope, {
				scope: action === 'share' ? scope : undefined,
				placement: dashboards.topPlacement,
			});
			return action === 'unshare' && moved !== undefined && shown !== -1
				? dashboardsIn(undefined, moved)[shown]
				: undefined;
		}
		if (action === 'lock') {
			dashboards.lockDashboards(folderContents(row.scope, id).dashboards, value === 'true');
		}
		if (action === 'rename') {
			renameFolder(row.scope, id, value);
		}
		if (action === 'color') {
			setFolderColor(row.scope, id, input.color);
		}
		if (action === 'ungroup') {
			ungroupFolder(row.scope, dashboards.openIdsIn(row.scope), id);
		}
		if (action === 'close') {
			dashboards.closeFolders(row.scope, [id]);
		}
		return undefined;
	}
	const current = dashboards.getDashboard(id)!;
	const { layout } = current;
	switch (action) {
		case 'share':
			if (scope === undefined || input.target !== scope || row.scope !== undefined || !shareDashboards([id])) {
				throw new Error('Connect to your team to share dashboards.');
			}
			return id;
		case 'unshare':
			if (row.scope === undefined) {
				throw new Error('Dashboard is no longer shared.');
			}
			return placeDashboard(id, { scope: undefined, placement: dashboards.topPlacement });
		case 'duplicate':
			return dashboards.duplicateDashboards([id])[0];
		case 'folderWith': {
			const folder = createFolder(
				row.scope,
				dashboards.openIdsIn(row.scope),
				{ parentId: row.parentId, afterId: id },
				value,
			);
			dashboards.placeItems(row.scope, [id], { parentId: folder, afterId: undefined });
			return undefined;
		}
		case 'close':
			dashboards.deleteDashboard(id);
			return undefined;
		case 'rename':
			dashboards.renameDashboard(id, value);
			return undefined;
		case 'lock':
			dashboards.lockDashboards([id], value === 'true');
			return undefined;
		case 'undo':
			dashboards.undoDashboard(id);
			return undefined;
		case 'redo':
			dashboards.redoDashboard(id);
			return undefined;
		case 'notes': {
			const { doc } = dashboards.getDoc(id);
			if (getDashboardNotes(doc).toString() !== input.previous) {
				throw new Error('Notes have changed. Reopen them before saving.');
			}
			setDashboardNotes(doc, value);
			return undefined;
		}
		case 'formula':
			if (current.locked === true) {
				throw new Error('Unlock the dashboard first.');
			}
			setComputedEntry(id, input.target, value ? { formula: value, unit: input.unit } : undefined);
			return undefined;
	}
	if (action === 'options') {
		const changes = input.changes ?? [];
		const edited = applyWidgetChanges(layout, changes);
		dashboards.updateDashboard(id, (d) => ({
			...d,
			layout: edited,
			focusedPaneId: changes.length === 1 ? changes[0]!.pane : d.focusedPaneId,
		}));
		return undefined;
	}
	if (action === 'resize' || action === 'balance') {
		const resized = action === 'balance' ? balanceLayout(layout) : applyResizes(layout, input.resizes ?? []);
		if (!resized) {
			throw new Error('The panes changed. Try resizing them again.');
		}
		dashboards.updateDashboard(id, (d) => ({ ...d, layout: resized }));
		return undefined;
	}
	const active = findPane(layout, pane);
	if (!active) {
		throw new Error('This pane was closed.');
	}
	const changed = () => widgetDiffers(active.widget, input.previous);
	const zoomed = getZoomedPane(current);
	let next = layout;
	let focused = pane;
	function show(edit: { layout: PaneNode; focused: string }) {
		next = edit.layout;
		({ focused } = edit);
	}
	switch (action) {
		case 'focus':
			focusPane(id, pane);
			return undefined;
		// Where panes are shown together, selecting one that's hidden by the zoomed pane zooms it instead
		case 'select':
			if (zoomed === undefined || zoomed.id === pane) {
				focusPane(id, pane);
			} else {
				toggleZoom(id, pane);
			}
			return undefined;
		case 'zoom':
			toggleZoom(id, pane);
			return undefined;
		case 'toggleEntry':
			if (widgetBindings(active.widget).some(({ name }) => name === entries[0]) === input.checked) {
				return id;
			}
			show(toggleEntry(layout, active, entries[0]!, input.checked === true ? value : undefined, input.compatible));
			break;
		case 'toggleGroup':
			show(toggleGroup(layout, active, group, input.checked === true));
			break;
		case 'tuneFolder':
			show(tuneFolder(layout, active, value));
			break;
		case 'split':
			show(splitWithWidget(layout, pane, input, value ? makeWidget(value, entries, layout) : undefined));
			break;
		case 'remove': {
			const order = panes(layout);
			next = closePane(layout, pane);
			focused = panes(next)[Math.max(0, order.indexOf(active) - 1)]!.id;
			break;
		}
		case 'widget':
			if (input.previous && changed()) {
				throw new Error('This widget changed. Reopen it before editing.');
			}
			if (active.widget) {
				const definition = getWidgetDefinition(value);
				if (!definition) {
					throw new Error('Unknown widget.');
				}
				// Keep the bindings themselves. A new binding with the same name would lose its role, color, and pinned source.
				const kept = new Set(entries);
				next = changeWidgetKeeping(layout, pane, definition, (name) => kept.has(name));
			} else {
				next = setPaneWidget(layout, pane, makeWidget(value, entries, layout));
			}
			break;
		case 'add':
		case 'entries':
			if (active.widget?.type !== value || (action === 'entries' && input.previous && changed())) {
				throw new Error('The widget changed. Reopen the entry picker.');
			}
			next = action === 'add' ? addEntries(layout, pane, entries) : setBoundEntries(layout, pane, entries);
			break;
		default:
			throw new Error('Unknown dashboard action.');
	}
	dashboards.updateDashboard(id, (d) => ({ ...d, layout: next, focusedPaneId: focused }));
	return action === 'toggleEntry' || action === 'toggleGroup' || action === 'tuneFolder' ? id : focused;
}
