// The native apps present Studio's sidebar and pane controls. The original document stays here, including on phones.
import { getDashboardNotes, setDashboardNotes } from '@doglog/dashboards/dashboards/doc';

import {
	canSplitPane,
	closePane,
	createPane,
	findPane,
	panes,
	setPaneWidget,
	splitPane,
	type PaneNode,
} from '@doglog/dashboards/panes/layout';
import { hashKey } from '@tanstack/react-query';
import * as z from 'zod';
import {
	addEntries,
	boundEntryCount,
	createWidget,
	entryLimit,
	setBoundEntries,
	widgetBindings,
} from '@doglog/dashboards/widgets/bindings';
import { getWidgetDefinition } from '@doglog/dashboards/widgets/definitions';
import { initialOptions } from '@doglog/dashboards/widgets/options';

import { canAccessScope, savedDashboardTeam, sharingDestination } from './ios-sharing';
import { setComputedEntry } from '@/dashboards/computed';
import * as dashboards from '@/dashboards/dashboards';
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
	compatible?: string[];
	checked?: boolean;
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
	return createWidget(definition, entries.length === 0 ? undefined : entries, initialOptions(definition, layout));
}

export function changeDashboard(input: Action, team?: string): string | undefined {
	const { id, action, pane, value, entries, parent, after } = input;
	const scope = sharingDestination(team);
	const needsConnection = action === 'share' || action === 'unshare' || action === 'close';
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
			const layout = createPane();
			const widget = makeWidget(value, entries, layout);
			const dashboard = dashboards.createDashboard('top', { layout });
			// Keep the first tap undoable, just like a tap in an existing empty pane.
			dashboards.updateDashboard(dashboard.id, (d) => ({
				...d,
				layout: { ...layout, widget },
				focusedPaneId: layout.id,
			}));
			return dashboard.id;
		}
	}
	if (action === 'create') {
		const layout = createPane();
		return dashboards.createDashboard('top', {
			layout: value ? { ...layout, widget: makeWidget(value, entries, layout) } : layout,
		}).id;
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
		return createFolder(destination, dashboards.openIdsIn(destination), dashboards.topPlacement, value);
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
			moveFolder(undefined, id, row.scope, {
				scope: action === 'share' ? scope : undefined,
				placement: dashboards.topPlacement,
			});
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
	const active = findPane(layout, pane);
	if (!active) {
		throw new Error('This pane was closed.');
	}
	// The document can return object keys in a different order after a round trip.
	const changed = () => hashKey([active.widget]) !== hashKey([parseWidget(input.previous)]);
	let next = layout;
	let focused = pane;
	function split(direction: Action['direction']) {
		if (!canSplitPane(layout, pane, direction)) {
			throw new Error(
				action === 'toggleEntry'
					? 'No more panes fit to the right. Choose another pane or create a new dashboard.'
					: 'No more panes fit in this direction.',
			);
		}
		const added = createPane();
		next = splitPane(layout, pane, direction, added);
		if (value) {
			next = setPaneWidget(next, added.id, makeWidget(value, entries, layout));
		}
		focused = added.id;
	}
	switch (action) {
		case 'focus':
			focusPane(id, pane);
			return undefined;
		case 'toggleEntry': {
			const { widget } = active;
			const bindings = widgetBindings(widget);
			const names = bindings.map(({ name }) => name);
			const name = entries[0]!;
			if (names.includes(name) === input.checked) {
				return id;
			}
			if (!widget) {
				next = setPaneWidget(layout, pane, makeWidget(value, entries, layout));
				break;
			}
			if (input.checked === false) {
				next = setBoundEntries(
					layout,
					pane,
					names.filter((entry) => entry !== name),
				);
				break;
			}
			if (
				(widget.type === value || input.compatible?.includes(widget.type) === true) &&
				boundEntryCount(bindings) < entryLimit(widget.type)
			) {
				next = addEntries(layout, pane, entries);
				break;
			}
			split('row');
			break;
		}
		case 'split':
			split(input.direction);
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
			next = setPaneWidget(layout, pane, makeWidget(value, entries.slice(0, entryLimit(value)), layout));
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
	dashboards.updateDashboard(id, (d) => ({ ...d, layout: next, focusedPaneId: focused }));
	return action === 'toggleEntry' ? id : focused;
}
