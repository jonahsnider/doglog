import { compareLogNames, parseLogName } from '@doglog/logs/names';
import { logLabel } from '@/sync/format';
import { openNt } from '@/nt/client';
import type { RemoteLog } from '@/sync/plan';
import { type RobotEnabledWatcher, watchRobotEnabled } from '@/sync/robot-enabled';
import { largestByName } from '@doglog/logs/copies';
import { groupRecordings } from '@doglog/logs/groups';

declare const webkit: { messageHandlers: { robotEnabled: { postMessage(paused: boolean): void } } };

let watcher: RobotEnabledWatcher | undefined;
let heartbeat: ReturnType<typeof setTimeout> | undefined;

function changed() {
	clearTimeout(heartbeat);
	const delay = watcher?.pausedFor() ?? 0;
	// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native handler.
	webkit.messageHandlers.robotEnabled.postMessage(delay > 0);
	// A suspended web view stops reporting. Native transfers can then pause until the watcher returns.
	if (watcher) {
		heartbeat = setTimeout(changed, Math.min(delay || 1000, 1000));
	}
}

export const robotDownloads = {
	async watch(host: string) {
		watcher?.stop();
		watcher = undefined;
		clearTimeout(heartbeat);
		if (host) {
			watcher = watchRobotEnabled(await openNt(host), changed);
			changed();
		}
	},
	plan(remote: RemoteLog[]) {
		const largest = largestByName(remote);
		const groups = groupRecordings(largest.keys());
		return {
			logs: [...largest.values()]
				.toSorted(
					(a, b) =>
						(parseLogName(b.name)?.date.getTime() ?? 0) - (parseLogName(a.name)?.date.getTime() ?? 0) ||
						compareLogNames(a.name, b.name),
				)
				.map((log) => ({
					name: log.name,
					path: log.path,
					size: log.size,
					label: logLabel(log.name),
					dir: groups.get(log.name)?.folder ?? log.name,
					run: groups.get(log.name)?.key ?? log.name,
				})),
		};
	},
};
