// SwiftUI presents Studio's sidebar and pane controls. The original document stays here, including on phones.
import { getDashboardNotes, setDashboardNotes } from '@doglog/dashboards/dashboards/doc';

import {
	canMovePane,
	findParent,
	canJoinLayouts,
	canSplitPane,
	closePane,
	createPane,
	findPane,
	movePane,
	panes,
	setPaneWidget,
	splitPane,
	type PaneNode,
} from '@doglog/dashboards/panes/layout';
import { hashKey } from '@tanstack/react-query';
import * as z from 'zod';
import { addEntries, createWidget, setBoundEntries } from '@doglog/dashboards/widgets/bindings';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';
import { initialOptions } from '@doglog/dashboards/widgets/options';

import { movePaneToNewDashboard, combineDashboards } from '@/dashboards/panes';
import { canAccessScope, sharingDestination } from './ios-sharing';
import { setComputedEntry } from '@/dashboards/computed';
import {
	closeFolders,
	closedStore,
	createDashboard,
	deleteDashboard,
	duplicateDashboards,
	getDashboard,
	getDoc,
	getSharing,
	getSidebarRows,
	lockDashboards,
	openIdsIn,
	placeItems,
	redoDashboard,
	renameDashboard,
	reopenClosedDashboards,
	topPlacement,
	undoDashboard,
	updateDashboard,
} from '@/dashboards/dashboards';
import { createFolder, folderContents, renameFolder, setFolderColor } from '@/dashboards/folders';
import { focusPane } from '@/dashboards/pane-state';
import { moveFolder, placeDashboard, shareDashboards } from '@/dashboards/sharing';

type Action = {
	id: string;
	action: string;
	pane: string;
	value: string;
	entries: string[];
	parent?: string;
	after?: string;
	direction: 'row' | 'column';
	target: string;
	side: 'left' | 'right' | 'top' | 'bottom';
	previous: string;
	unit?: string;
	color?: number;
	scope?: string;
};

function parseWidget(value: string) {
	return z.object({ type: z.string(), config: z.unknown() }).parse(JSON.parse(value));
}

function makeWidget(type: string, entries: string[], layout: PaneNode) {
	const definition = getWidgetDefinition(type);
	if (!definition) {
		throw new Error('Unknown widget.');
	}
	return createWidget(definition, entries, initialOptions(definition, layout));
}

export function changeDashboard(input: Action, team?: string): string | undefined {
	const { id, action, pane, value, entries, parent, after } = input;
	const scope = sharingDestination(team);
	if (!canAccessScope(input.scope, team) || !canAccessScope(scope, team)) {
		throw new Error('Reconnect before editing this shared dashboard.');
	}
	const rows = getSidebarRows();
	const row = [...rows.local, ...rows.shared].find((item) => item.id === id);
	const destination = input.scope;
	if (action === 'preview') {
		if (input.previous) {
			const widget = parseWidget(input.previous);
			if (widget.type === value) {
				const base = { ...createPane(), widget };
				return JSON.stringify(findPane(setBoundEntries(base, base.id, entries), base.id)?.widget);
			}
		}
		return JSON.stringify(makeWidget(value, entries, createPane()));
	}
	if (action === 'savePreview') {
		const widget = parseWidget(value);
		return createDashboard('top', { layout: { ...createPane(), widget } }).id;
	}
	if (action === 'create') {
		const layout = createPane();
		return createDashboard('top', {
			layout: value ? { ...layout, widget: makeWidget(value, entries, layout) } : layout,
		}).id;
	}
	if (action === 'reopen') {
		const last = closedStore.get().at(-1);
		if (
			last !== undefined &&
			last.some((item) => {
				const from = item.folder ? item.folder.scope : getSharing(item.id).scope;
				return !canAccessScope(from, team);
			})
		) {
			throw new Error('Reconnect to the original team to reopen this dashboard.');
		}
		return reopenClosedDashboards()?.id;
	}
	if (action === 'folder') {
		return createFolder(destination, openIdsIn(destination), topPlacement, value);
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
		placeItems(row.scope, [id], { parentId: parent, afterId: after });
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
			moveFolder(undefined, id, row.scope, { scope: action === 'share' ? scope : undefined, placement: topPlacement });
		}
		if (action === 'lock') {
			lockDashboards(folderContents(row.scope, id).dashboards, value === 'true');
		}
		if (action === 'rename') {
			renameFolder(row.scope, id, value);
		}
		if (action === 'color') {
			setFolderColor(row.scope, id, input.color);
		}
		if (action === 'close') {
			closeFolders(row.scope, [id]);
		}
		return undefined;
	}
	const current = getDashboard(id)!;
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
			return placeDashboard(id, { scope: undefined, placement: topPlacement });
		case 'duplicate':
			return duplicateDashboards([id])[0];
		case 'close':
			deleteDashboard(id);
			return undefined;
		case 'rename':
			renameDashboard(id, value);
			return undefined;
		case 'lock':
			lockDashboards([id], value === 'true');
			return undefined;
		case 'undo':
			undoDashboard(id);
			return undefined;
		case 'redo':
			redoDashboard(id);
			return undefined;
		case 'notes': {
			const { doc } = getDoc(id);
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
		case 'combine': {
			const other = getDashboard(input.target);
			if (
				!other ||
				!rows.local
					.concat(rows.shared)
					.some((item) => item.id === input.target && item.scope === destination && item.kind === 'dashboard') ||
				!canJoinLayouts([layout, other.layout])
			) {
				throw new Error('These dashboards cannot fit together.');
			}
			combineDashboards(id, input.target, 'right');
			return undefined;
		}
	}
	const active = findPane(layout, pane);
	if (!active) {
		throw new Error('This pane was closed.');
	}
	// The document can return object keys in a different order after a round trip.
	const changed = () => hashKey([active.widget]) !== hashKey([parseWidget(input.previous)]);
	let next = layout;
	let focused = pane;
	switch (action) {
		case 'detach':
			movePaneToNewDashboard(id, pane, { scope: row.scope, placement: { parentId: row.parentId, afterId: id } });
			return undefined;
		case 'focus':
			focusPane(id, pane);
			return undefined;
		case 'split': {
			if (!canSplitPane(layout, pane, input.direction)) {
				throw new Error('No more panes fit in this direction.');
			}
			const added = createPane();
			next = splitPane(layout, pane, input.direction, added);
			if (value) {
				next = setPaneWidget(next, added.id, makeWidget(value, entries, layout));
			}
			focused = added.id;
			break;
		}
		case 'remove': {
			const order = panes(layout);
			next = closePane(layout, pane);
			focused = panes(next)[Math.max(0, order.indexOf(active) - 1)]!.id;
			break;
		}
		case 'reorder': {
			let side = input.side;
			if (findParent(layout, input.target)?.direction === 'column') {
				side = side === 'left' ? 'top' : 'bottom';
			}
			if (!findPane(layout, input.target) || !canMovePane(layout, pane, input.target, side)) {
				throw new Error('This pane does not fit there.');
			}
			next = movePane(layout, pane, input.target, side);
			break;
		}
		case 'widget':
			if (input.previous && changed()) {
				throw new Error('This widget changed. Reopen it before editing.');
			}
			next = setPaneWidget(layout, pane, value ? makeWidget(value, entries, layout) : undefined);
			break;
		case 'add':
		case 'entries':
			if (active.widget?.type !== value || (action === 'entries' && input.previous && changed())) {
				throw new Error('The widget changed. Reopen the entry picker.');
			}
			next = action === 'add' ? addEntries(layout, pane, entries) : setBoundEntries(layout, pane, entries);
			break;
		case 'options': {
			if (changed()) {
				throw new Error('This widget changed. Reopen it before editing.');
			}
			const widget = parseWidget(value);
			if (widget.type !== active.widget?.type) {
				throw new Error('Widget type changed.');
			}
			next = setPaneWidget(layout, pane, widget);
			break;
		}
		default:
			throw new Error('Unknown dashboard action.');
	}
	updateDashboard(id, (d) => ({ ...d, layout: next, focusedPaneId: focused }));
	return focused;
}
