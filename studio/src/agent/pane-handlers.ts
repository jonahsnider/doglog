import type { Handlers } from '@doglog/dashboards/agent/commands';
import {
	addPane,
	changePane,
	movePane,
	closePane,
	addBindings,
	changeBinding,
	removeBinding,
} from '@/dashboards/operations';
export const paneHandlers: Pick<
	Handlers,
	'pane_create' | 'pane_update' | 'pane_move' | 'pane_delete' | 'binding_create' | 'binding_update' | 'binding_delete'
> = {
	pane_create: addPane,
	pane_update: changePane,
	pane_move: movePane,
	pane_delete: closePane,
	binding_create: addBindings,
	binding_update: changeBinding,
	binding_delete: removeBinding,
};
