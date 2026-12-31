import type { Dashboard, DashboardRequest } from './dashboard.ts';
export type { Dashboard, DashboardRequest } from './dashboard.ts';
import type { Catalog, Columns, Entry, NotifyOptions, PageTarget, Timeline } from './protocol.ts';
export type { Entry, NotifyOptions, PageTarget, Source, Timeline } from './protocol.ts';

import type { Json, ExtensionStorage } from './storage.ts';
export type { Json, ExtensionStorage } from './storage.ts';

/** How the command was started. */
export type CommandTrigger =
	| { type: 'palette' | 'shortcut' }
	| { type: 'entry'; dashboardId: string; name: string; source?: string }
	| { type: 'widget'; dashboardId: string; paneId: string; widgetType: string }
	| {
			type: 'timeline';
			/** Selected time in seconds from the start of the displayed timeline, the same clock as `seek` and `samples`. */
			time: number;
	  }
	| { type: 'mcp'; args: Json };

export interface CommandContext extends Catalog {
	readonly trigger: CommandTrigger;
	readonly storage: ExtensionStorage;
	readonly timeline: Timeline;
	dashboard(request: DashboardRequest): Promise<Dashboard>;
	samples(entry: Entry): Promise<Columns<unknown>>;
	seek(time: number): void;
	notify(message: string, options?: NotifyOptions): void;
	/** Opens one of this extension's pages. `replace` overwrites the current history entry. */
	openPage(target: PageTarget & { replace?: boolean }): void;
}

export interface ExtensionCommand {
	run(context: CommandContext): Json | void | Promise<Json | void>;
}

export function defineCommand(command: ExtensionCommand): ExtensionCommand {
	return command;
}
