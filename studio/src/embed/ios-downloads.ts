import { logLabel } from '@/sync/format';
import { openNt } from '@/nt/client';
import { type LocalLog, type RemoteLog, planSync } from '@/sync/plan';
import { type RobotEnabledWatcher, watchRobotEnabled } from '@/sync/robot-enabled';
import { runFolders } from '@/sync/runs';

declare const webkit: { messageHandlers: { robotEnabled: { postMessage(paused: boolean): void } } };

let watcher: RobotEnabledWatcher | undefined;
let resume: ReturnType<typeof setTimeout> | undefined;

function changed() {
	clearTimeout(resume);
	const delay = watcher?.pausedFor() ?? 0;
	// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native handler.
	webkit.messageHandlers.robotEnabled.postMessage(delay > 0);
	if (delay > 0 && Number.isFinite(delay)) {
		resume = setTimeout(changed, delay);
	}
}

export const robotDownloads = {
	async watch(host: string) {
		watcher?.stop();
		watcher = undefined;
		clearTimeout(resume);
		if (host) {
			watcher = watchRobotEnabled(await openNt(host), changed);
			changed();
		}
	},
	plan(
		remote: RemoteLog[],
		local: LocalLog[],
		days: number,
		officialOnly: boolean,
		limit: number,
		uploaded: Record<string, number> | null,
	) {
		const plan = planSync(
			remote,
			local,
			{
				days,
				officialOnly,
				capBytes: limit || undefined,
				canDelete: (log) => !uploaded || uploaded[log.name] === log.size,
			},
			Date.now(),
		);
		const folders = runFolders(plan.logs.map(({ name }) => name));
		const existing = new Map(local.map(({ name, dir }) => [name, dir]));
		const queued = new Map(plan.downloads.map(({ log, offset }) => [log.name, { path: log.path, offset }]));
		return {
			logs: plan.logs.map((log) => ({
				...log,
				label: logLabel(log.name),
				dir: existing.get(log.name) ?? folders.get(log.name),
				...queued.get(log.name),
			})),
			deletions: plan.deletions,
			waiting: plan.waitingToDelete,
		};
	},
};
