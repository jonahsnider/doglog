// Agent commands for dashboards, through the same functions the user's edits use, so they're undoable, saved, and shared
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { tooManyPanes } from '@doglog/dashboards/agent/layouts';
import { currentDashboard } from '@/commands/dashboard-commands';
import {
	canDeleteDashboards,
	deleteDashboard,
	duplicateDashboards,
	getDashboards,
	getSharing,
	lockDashboards,
	renameDashboard,
} from '@/dashboards/dashboards';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import { requireUnlocked } from '@doglog/dashboards/dashboards/lock';
import { splitDashboards } from '@/dashboards/panes';
import { canMoveBetween, canShareDashboards, moveDashboardToSection } from '@/dashboards/sharing';
import { getSource } from '@/data/source';
import { canJoinLayouts, findPane } from '@doglog/dashboards/panes/layout';
import { saveCaptureImage } from '@/desktop/capture';
import { canExportVideo, saveDashboardVideo } from '@/desktop/video-export';

import { getRouter, showDashboard } from '@/lib/app-router';
import { createAndShowDashboard, describeDashboard, requireDashboard } from '@/dashboards/operations';

function requireClosable(ids: readonly string[]) {
	if (!canDeleteDashboards(ids)) {
		throw new AgentError('Connect to the robot or Cloud before closing shared dashboards.');
	}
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

	dashboard_create: createAndShowDashboard,

	dashboard_update: ({ dashboardId, name, locked, shared }) => {
		const dashboard = requireDashboard(dashboardId);
		// Reject unavailable sharing changes before applying a rename or lock.
		const changeSharing = shared !== undefined && shared !== dashboard.shared;
		if (changeSharing) {
			const allowed = shared
				? canShareDashboards()
				: canMoveBetween(getSharing(dashboardId).scope, undefined) && canDeleteDashboards([dashboardId]);
			if (!allowed) {
				throw new AgentError('Dashboard sharing is unavailable. Check your connection to the robot or Cloud.');
			}
		}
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
		const id = changeSharing ? (moveDashboardToSection(getRouter(), dashboardId, shared) ?? dashboardId) : dashboardId;
		return describeDashboard(id);
	},

	dashboard_delete: ({ dashboardId }) => {
		requireDashboard(dashboardId);
		requireClosable([dashboardId]);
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
		const [first, ...others] = dashboardIds;
		requireClosable(others);
		// Shown first, like the user combining them, so closing the others doesn't show another dashboard
		await showDashboard(first!);
		if (!splitDashboards(dashboardIds)) {
			throw new AgentError('The dashboards changed. Check `dashboard_list` and try again.');
		}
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
