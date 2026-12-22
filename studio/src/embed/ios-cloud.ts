import { remoteBridge } from './ios-remote';
import { openRemote } from '@/relay/manager';
import { relayError, relayProvider, relayRobots, relaySupported, remoteHost, relayVersion } from '@/relay/state';
import { dashboardRows, widgetChoices } from './ios-sidebar';
import { importNativeDashboards } from './ios-import';
import { logLabel, runMatchLabel } from '@/sync/format';
import { cloudClient } from '@/cloud/deployment';
import { cloudAccountStore, cloudReadyStore, cloudSessionStore } from '@/cloud/session';
import { teamCodecStore } from '@/cloud/team-secret';
import { closedStore, subscribeDashboards } from '@/dashboards/dashboards';
import { createStorage } from '@/storage/client';
import { groupBy } from '@/lib/group-by';
import { logLinkTarget, runLinkTarget } from '@/link-previews/log-link-preview';
import { defaultRunLogs } from '@/sync/runs';
import { fetchRuns, fetchRunsAt, loadOlderRuns, olderRunsStore, searchRuns } from '@/storage/cloud-runs-fetch';
import { cloudRunsStore, type CloudRuns } from '@/storage/cloud-runs';
import { cachedListing, storedLogs } from '@/storage/listing';
import { runUploads, statusStore, retryUploads } from '@/storage/uploads';
import { folderStore, plannedStore } from '@/sync/sync';
import { updateSyncSettings } from '@/sync/sync-settings';
import type { PlannedLog, LocalLog } from '@/sync/plan';
import { iosCloud } from './mode';
import { isLogFileName } from '@/storage/format';
import { cloudRuns, openableLogs } from '@/storage/runs';
import { teamStorageStore } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';
import { followLiveRobot, sharingDestination } from './ios-sharing';
import { encodeBase64, socketEvents } from './ios-socket';

import { changeDashboard } from './ios-dashboards';

declare const webkit: {
	messageHandlers: { relay: { postMessage(state: object): void }; cloudState: { postMessage(state: object): void } };
};

const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

/** Keep the same run order and file associations as the web runs table. */
export function runDays(data: CloudRuns) {
	const runs = cloudRuns(data, undefined).flatMap((run) => {
		const logs = openableLogs(run).flatMap(({ fileId, name, size }) =>
			fileId && isLogFileName(name.toLowerCase()) ? [{ id: fileId, name, size }] : [],
		);
		if (!run.id || logs.length === 0) {
			return [];
		}
		return [
			{
				id: run.id,
				day: run.start === 0 ? 'No date' : day.format(run.start),
				time: run.start === 0 ? null : time.format(run.start),
				match: runMatchLabel(run) ?? null,
				event: run.event ?? null,
				kind: run.kind,
				duration: run.duration ?? null,
				logs,
			},
		];
	});
	return [...groupBy(runs, (run) => run.day)].map(([date, items]) => ({ date, runs: items }));
}

export function linkedLogs(data: CloudRuns, pathname: string) {
	const run = runLinkTarget(pathname);
	if (run) {
		const found = cloudRuns(data, undefined).find((item) => item.id === run.id);
		return {
			ids: found
				? defaultRunLogs(found).flatMap((log) => (log.fileId && log.missing !== true ? [log.fileId] : []))
				: [],
		};
	}
	const path = logLinkTarget(pathname);
	if (path === undefined) {
		return { ids: [] };
	}
	const exact = data.files.find((file) => file.path === path);
	if (exact?.kind === 'log') {
		return { ids: exact.missing ? [] : [exact.id] };
	}
	const folder = exact ? path.split('/').slice(0, -1).join('/') : path;
	const ids = data.files.flatMap((file) =>
		file.kind === 'log' && !file.missing && file.path !== undefined && (!folder || file.path.startsWith(`${folder}/`))
			? [file.id]
			: [],
	);
	return { ids, folder };
}

/** Only the native Cloud window runs this. Storage credentials, session tokens and team secrets stay in that window. */
export function startCloudBridge() {
	const mine = cloudClient.watchQuery(api.teams.getMine, {});
	let stopWatching: (() => void) | undefined;
	let transfer: { bytes?: Uint8Array } | undefined;

	function team() {
		const session = cloudSessionStore.get();
		if (!session || !cloudAccountStore.get()) {
			return undefined;
		}
		try {
			const current = mine.localQueryResult();
			return current?.id === session.teamId && current.membershipId === session.membershipId ? current : undefined;
		} catch {
			// Don't expose cached data until Cloud can confirm membership again.
			return undefined;
		}
	}

	function access() {
		const current = team();
		const codec = teamCodecStore.get();
		const ready =
			current !== undefined && typeof codec === 'object' && codec.epoch === current.epoch && cloudReadyStore.get();
		const stored = teamStorageStore.get();
		const storage = ready && stored?.teamId === current.id ? stored : undefined;
		return { current, ready, storage };
	}

	function publish() {
		const account = cloudAccountStore.get();
		const { current, ready, storage } = access();
		if (!storage) {
			transfer = undefined;
			if (folderStore.get()) {
				folderStore.set(undefined);
			}
		}
		const runs = cloudRunsStore.get();
		const upload = statusStore.get();
		const available = runs !== undefined && runs.teamId === storage?.teamId;
		const state = {
			signedIn: account !== null,
			relaySupported,
			robots: ready
				? (relayRobots.get()?.map((robot) => ({
						id: robot.id,
						name: robot.name,
						host: remoteHost(robot),
						enabled: robot.enabled,
						available: robot.providers.some((p) => p.version === relayVersion),
					})) ?? null)
				: null,
			...(account && account.displayName !== null && { account: account.displayName }),
			...(current && { team: current.name }),
			...(current && current.defaults.teamNumber !== null && { teamNumber: current.defaults.teamNumber }),
			ready,
			shareScope: sharingDestination(ready ? current?.id : undefined),
			dashboards: dashboardRows(ready ? current?.id : undefined),
			widgets: widgetChoices,
			reopen: closedStore.get().length > 0,
			storageReady: available,
			...(storage && {
				upload: upload.type === 'uploading' ? { ...upload, name: logLabel(upload.name) } : upload,
				stored: Object.fromEntries([...storedLogs(cachedListing())].map(([name, file]) => [name, file.size])),
			}),
			days: available ? runDays(runs) : [],
			hasOlder: available && !olderRunsStore.get().done,
		};
		// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native script handler
		webkit.messageHandlers.cloudState.postMessage(state);
	}

	function membershipChanged() {
		transfer = undefined;
		if (cloudSessionStore.get()) {
			stopWatching ??= mine.onUpdate(publish);
		} else {
			stopWatching?.();
			stopWatching = undefined;
		}
		publish();
	}

	Object.assign(window, {
		studioCloud: {
			robot: followLiveRobot(),
			remote: remoteBridge(openRemote),
			syncLogs(logs: (PlannedLog & LocalLog)[], active: boolean) {
				plannedStore.set({ logs, at: Date.now() });
				folderStore.set(
					active && access().storage ? { path: '', logs: logs.filter((log) => log.state === 'synced') } : undefined,
				);
			},
			setUploads(enabled: boolean) {
				updateSyncSettings({ uploadsEnabled: enabled });
				if (enabled) {
					retryUploads();
				}
			},
			socketEvents,
			importNativeDashboards,
			change(input: Parameters<typeof changeDashboard>[0]) {
				const { current, ready } = access();
				return changeDashboard(input, ready ? current?.id : undefined);
			},
			async linked(pathname: string) {
				const store = access().storage;
				if (!store) {
					throw new Error('Team storage is unavailable.');
				}
				const run = runLinkTarget(pathname);
				const path = logLinkTarget(pathname);
				if (run) {
					await fetchRuns([run.id]);
				} else if (path === undefined) {
					throw new Error('Invalid team link.');
				} else {
					await fetchRunsAt(path);
				}
				const runs = cloudRunsStore.get();
				if (access().storage !== store || runs?.teamId !== store.teamId) {
					throw new Error('Cloud access changed.');
				}
				return linkedLogs(runs, pathname);
			},
			async older(search: string) {
				if (!access().storage) {
					return;
				}
				if (search) {
					await searchRuns(search);
				} else {
					await loadOlderRuns();
					publish();
				}
			},
			async download(id: string) {
				const store = access().storage;
				const runs = cloudRunsStore.get();
				const file = runs?.files.find((item) => item.id === id);
				if (
					!store ||
					runs?.teamId !== store.teamId ||
					file?.path === undefined ||
					file.kind !== 'log' ||
					file.missing ||
					!isLogFileName(file.path.toLowerCase())
				) {
					throw new Error('This Cloud log is unavailable.');
				}
				const active: typeof transfer = {};
				transfer = active;
				const bytes = await createStorage(store.connection).read(file.path);
				if (transfer !== active || access().storage !== store) {
					throw new Error('Cloud access changed during the download.');
				}
				active.bytes = new Uint8Array(bytes);
				return bytes.byteLength;
			},
			chunk(offset: number) {
				const bytes = transfer?.bytes;
				if (!bytes || !access().storage || !Number.isSafeInteger(offset) || offset < 0 || offset >= bytes.length) {
					throw new Error('No Cloud log data at this position.');
				}
				return encodeBase64(bytes.subarray(offset, offset + 512 * 1024));
			},
			endDownload() {
				transfer = undefined;
			},
		},
	});

	if (iosCloud) {
		statusStore.subscribe(publish);
		relayRobots.subscribe(publish);
		const publishProvider = () => {
			const data = { provider: relayProvider.get() ?? null, error: relayError.get() ?? null };
			// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native script handler
			webkit.messageHandlers.relay.postMessage(data);
		};
		relayProvider.subscribe(publishProvider);
		relayError.subscribe(publishProvider);
		void runUploads();
	}
	cloudSessionStore.subscribe(membershipChanged);
	cloudAccountStore.subscribe(publish);
	cloudReadyStore.subscribe(publish);
	teamCodecStore.subscribe(publish);
	teamStorageStore.subscribe(() => {
		transfer = undefined;
		publish();
	});
	cloudRunsStore.subscribe(publish);
	subscribeDashboards(publish);
	closedStore.subscribe(publish);
	membershipChanged();
}
