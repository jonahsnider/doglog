// Agent commands for dashboards, through the same functions the user's edits use, so they're undoable, saved, and shared
import type { RegisteredRouter } from '@tanstack/react-router';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { describeLayout } from '@doglog/dashboards/agent/describe-layout';
import { createInputLayout, tooManyPanes } from '@doglog/dashboards/agent/layouts';
import { currentDashboard } from '@/commands/dashboard-commands';
import { showNewDashboard } from '@/commands/commands';
import {
	createDashboard,
	type Dashboard,
	deleteDashboard,
	duplicateDashboards,
	getDashboard,
	getDashboards,
	lockDashboards,
	renameDashboard,
} from '@/dashboards/dashboards';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import { requireUnlocked } from '@doglog/dashboards/dashboards/lock';
import { splitDashboards } from '@/dashboards/panes';
import { moveDashboardToSection } from '@/dashboards/sharing';
import { flushData, getEntry } from '@/data/data-store';
import { getSource } from '@/data/source';
import { canJoinLayouts, createPane, findPane } from '@doglog/dashboards/panes/layout';
import { saveCaptureImage } from '@/desktop/capture';
import { canExportVideo, saveDashboardVideo } from '@/desktop/video-export';
import { isMobileLayout } from '@/lib/mobile-layout';
import { getWidgetType } from '@/widgets/registry';

let router: RegisteredRouter | undefined;

/** Lets commands show dashboards in this window, call once the router is created */
export function setAgentRouter(appRouter: RegisteredRouter): void {
	router = appRouter;
}

/** The router of this window, see `setAgentRouter()` */
export function getRouter(): RegisteredRouter {
	if (!router) {
		throw new Error('Agent commands ran before the router was set');
	}
	return router;
}

export async function showDashboard(id: string): Promise<void> {
	await getRouter().navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: id } });
}

export function requireDashboard(id: string): Dashboard {
	const dashboard = getDashboard(id);
	if (!dashboard) {
		throw new AgentError(`There's no dashboard \`${id}\`, see \`dashboard_list\`.`);
	}
	return dashboard;
}

/** Agents' layouts are checked against Studio's widget types and the active source's entries */
const layoutContext = { widgetType: getWidgetType, entryOf: getEntry };

/** A dashboard as `dashboard_get` returns it */
export function describeDashboard(id: string) {
	const dashboard = requireDashboard(id);
	flushData();
	const sourceOpen = getSource() !== undefined;
	return {
		id,
		name: dashboardName(dashboard),
		shared: dashboard.shared,
		locked: dashboard.locked === true,
		problems: sourceOpen ? undefined : ["No source is open, so bindings can't be checked against its entries."],
		layout: describeLayout(dashboard.layout, layoutContext, sourceOpen, isMobileLayout()),
	};
}

export const dashboardHandlers: Pick<
	Handlers,
	| 'dashboard_list'
	| 'dashboard_get'
	| 'dashboard_create'
	| 'dashboard_update'
	| 'dashboard_delete'
	| 'dashboard_duplicate'
	| 'dashboard_combine'
	| 'dashboard_capture'
	| 'dashboard_record'
> = {
	dashboard_list: () => {
		const shown = currentDashboard(getRouter())?.id;
		return {
			dashboards: getDashboards().map((dashboard) => ({
				id: dashboard.id,
				name: dashboardName(dashboard),
				shared: dashboard.shared,
				locked: dashboard.locked === true,
				shown: dashboard.id === shown,
			})),
		};
	},

	dashboard_get: ({ dashboardId }) => describeDashboard(dashboardId),

	dashboard_create: async ({ name, layout }) => {
		flushData();
		const trimmed = name?.trim();
		const { id } = createDashboard('top', {
			name: trimmed === '' ? undefined : trimmed,
			layout: layout ? createInputLayout(layout, layoutContext) : createPane(),
		});
		await showNewDashboard(getRouter(), id);
		return describeDashboard(id);
	},

	dashboard_update: ({ dashboardId, name, locked, shared }) => {
		const dashboard = requireDashboard(dashboardId);
		// Unlocked before renaming and locked after, so one call can do both
		if (locked === false) {
			lockDashboards([dashboardId], false);
		}
		if (name !== undefined) {
			renameDashboard(dashboardId, name);
		}
		if (locked === true) {
			lockDashboards([dashboardId], true);
		}
		const id =
			shared === undefined || shared === dashboard.shared
				? dashboardId
				: (moveDashboardToSection(getRouter(), dashboardId, shared) ?? dashboardId);
		return describeDashboard(id);
	},

	dashboard_delete: ({ dashboardId }) => {
		requireDashboard(dashboardId);
		deleteDashboard(dashboardId);
	},

	dashboard_duplicate: async ({ dashboardId }) => {
		requireDashboard(dashboardId);
		const [copyId] = duplicateDashboards([dashboardId]);
		await showDashboard(copyId!);
		return describeDashboard(copyId!);
	},

	dashboard_combine: async ({ dashboardIds }) => {
		const dashboards = dashboardIds.map((id) => requireDashboard(id));
		if (new Set(dashboardIds).size !== dashboardIds.length) {
			throw new AgentError('Each dashboard can only be combined once.');
		}
		if (!canJoinLayouts(dashboards.map((dashboard) => dashboard.layout))) {
			throw tooManyPanes('row');
		}
		// Checked before showing the first one, which would leave it shown for nothing
		requireUnlocked(dashboards);
		const [first] = dashboardIds;
		// Shown first, like the user combining them, so closing the others doesn't show another dashboard
		await showDashboard(first!);
		splitDashboards(dashboardIds);
		return describeDashboard(first!);
	},

	dashboard_capture: async (input) => {
		if (!STUDIO_DESKTOP) {
			throw new AgentError('Only the desktop app saves images.');
		}
		const dashboard = requireDashboard(input.dashboardId);
		if (input.paneId !== undefined && !findPane(dashboard.layout, input.paneId)) {
			throw new AgentError(`The dashboard has no pane \`${input.paneId}\`, see \`dashboard_get\`.`);
		}
		return { path: await saveCaptureImage(getRouter(), input) };
	},

	dashboard_record: async ({ dashboardId, start, end, path }) => {
		if (!STUDIO_DESKTOP) {
			throw new AgentError('Only the desktop app saves videos.');
		}
		const dashboard = requireDashboard(dashboardId);
		const source = getSource();
		if (source === undefined) {
			throw new AgentError('No source is open, open one with `source_update`.');
		}
		if (!canExportVideo(dashboard, source)) {
			throw new AgentError(
				'The dashboard needs a widget, and the source needs data, to save a video. Add one with `pane_update`, or check the source with `source_get`.',
			);
		}
		if (end <= start) {
			throw new AgentError('`end` must be after `start`.');
		}
		return {
			path: await saveDashboardVideo(getRouter(), {
				dashboardId,
				start: start * 1_000_000,
				end: end * 1_000_000,
				path,
			}),
		};
	},
};
