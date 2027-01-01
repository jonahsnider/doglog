import { unitKeys } from '@doglog/dashboards/data/unit-preferences';
import { unitOptions, changeUnit } from '@/change-unit';
import { settingsStore, updateSettings } from '@/settings';
import { startAndroidBridge } from './android';
import { remoteBridge } from './ios-remote';
import { relayDetails } from '@/relay/details';
import { openRemote } from '@/relay/manager';
import { relayError, relayProvider, relayRobots, relaySupported, remoteHost, relayVersion } from '@/relay/state';
import { dashboardPreview, dashboardRows, widgetChoices } from './ios-sidebar';
import { importNativeDashboards } from './ios-import';
import { logLabel } from '@/sync/format';
import { cloudClient } from '@/cloud/deployment';
import {
	cloudAccountStore,
	cloudReadyStore,
	cloudSessionStore,
	teamDefaultsStore,
	crashIdentityStore,
} from '@/cloud/session';
import { teamCodecStore } from '@/cloud/team-secret';
import { closedStore, subscribeDashboards } from '@/dashboards/dashboards';
import { createStorage } from '@/storage/client';
import { runDays, linkedLogs, moreLogs, recentRuns, storageReachable, watchNativeListing } from './ios-runs';
import { logLinkTarget, runLinkTarget } from '@/link-previews/log-link-preview';
import { fetchRuns, fetchRunsAt, loadOlderRuns, olderRunsStore, searchRuns } from '@/storage/cloud-runs-fetch';
import { onDayChange } from '@/storage/run-section';
import { cloudRunsStore } from '@/storage/cloud-runs';
import { cachedModelsStore, cloudProjectsStore, loadCloudProjects } from '@/three/cloud-robots';
import { cloudRobots, robotProjectRows } from './ios-robot-projects';
import { runKinds } from '@/storage/runs';
import { cachedListing, storedLogs } from '@/storage/listing';
import { uploadNativeLogs, statusStore } from '@/storage/uploads';
import { iosCloud } from './mode';
import { isLogFileName } from '@/storage/format';
import { type TeamStorage, teamStorageStore } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';
import { followLiveRobot, nativeTeam, sharingDestination } from './ios-sharing';
import { encodeBase64, socketEvents } from './ios-socket';

import { changeDashboard } from './ios-dashboards';

declare const webkit: {
	messageHandlers: { relay: { postMessage(state: object): void }; cloudState: { postMessage(state: object): void } };
};

/** Only the native Cloud window runs this. Storage credentials, session tokens and team secrets stay in that window. */
export function startCloudBridge(openCloudLink: (link: string) => Promise<void>) {
	startAndroidBridge();
	const mine = cloudClient.watchQuery(api.teams.getMine, {});
	let stopWatching: (() => void) | undefined;
	let batch: { storage: TeamStorage; controller: AbortController } | undefined;
	let transfer: { bytes?: Uint8Array } | undefined;

	function access() {
		const { current, settingsTeamId, teamNumber } = nativeTeam(mine);
		const codec = teamCodecStore.get();
		const ready =
			current !== undefined && typeof codec === 'object' && codec.epoch === current.epoch && cloudReadyStore.get();
		const stored = teamStorageStore.get();
		const storage = ready && stored?.teamId === current.id ? stored : undefined;
		return { current, ready, storage, settingsTeamId, teamNumber };
	}

	function publish() {
		const account = cloudAccountStore.get();
		const { current, ready, storage, settingsTeamId, teamNumber } = access();
		if (batch && batch.storage !== storage) {
			batch.controller.abort(new Error('Cloud access changed.'));
		}
		if (!storage) {
			transfer = undefined;
		}
		const runs = cloudRunsStore.get();
		const upload = storage?.connection.restriction === 'read-only' ? { type: 'read-only' as const } : statusStore.get();
		const available = runs !== undefined && runs.teamId === storage?.teamId;
		const dashboards = dashboardRows();
		const state = {
			signedIn: account !== null,
			crashIdentity: crashIdentityStore.get(),
			sharingName: settingsStore.get().name,
			units: account?.units ?? settingsStore.get().units,
			unitChoices: unitOptions,
			unitsReadOnly: account !== null && !account.id,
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
			robotProjects: robotProjectRows(settingsTeamId),
			cloudRobots: cloudRobots(settingsTeamId),
			...(account && account.displayName !== null && { account: account.displayName }),
			...(current && { team: current.name }),
			...(typeof teamNumber === 'number' && { teamNumber }),
			ready,
			shareScope: sharingDestination(ready ? current?.id : undefined),
			dashboards,
			dashboardPreview: dashboardPreview(dashboards),
			widgets: widgetChoices,
			reopen: closedStore.get().length > 0,
			storageReady: available,
			storageReachable: available && storageReachable(storage),
			...(storage && {
				upload: upload.type === 'uploading' ? { ...upload, name: logLabel(upload.name) } : upload,
				stored: Object.fromEntries([...storedLogs(cachedListing())].map(([name, file]) => [name, file.size])),
			}),
			today: new Date().toDateString(),
			runKinds,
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
			openCloudLink,
			robot: followLiveRobot(),
			setAppearance(dark: boolean, reduceMotion: boolean) {
				updateSettings({ theme: dark ? 'dark' : 'light', reduceMotion });
			},
			setUnit(key: string, value: string) {
				return changeUnit(unitKeys.parse(key), value === 'auto' ? null : value);
			},
			setSharingName(name: string) {
				if (!cloudAccountStore.get()) {
					updateSettings({ name });
				}
			},
			remote: remoteBridge(openRemote),
			recentRuns(local: Parameters<typeof recentRuns>[0]) {
				const storage = access().storage;
				const runs = cloudRunsStore.get();
				if (!storage || runs?.teamId !== storage.teamId) {
					return recentRuns(local, undefined);
				}
				return recentRuns(local, runs, storageReachable(storage));
			},
			moreLogs(sources: Parameters<typeof moreLogs>[1]) {
				const storage = access().storage;
				const runs = cloudRunsStore.get();
				return storage && runs?.teamId === storage.teamId ? moreLogs(runs, sources) : [];
			},
			async uploadLogs(logs: Parameters<typeof uploadNativeLogs>[0]) {
				const storage = access().storage;
				if (!storage) {
					throw new Error('Team storage is unavailable.');
				}
				if (batch) {
					throw new Error('An upload is already in progress.');
				}
				batch = { storage, controller: new AbortController() };
				try {
					const count = await uploadNativeLogs(logs, storage, batch.controller.signal);
					if (count < logs.length) {
						return `Uploaded ${count} of ${logs.length} logs. Skipped files with equal or larger copies in team storage.`;
					}
					return count === 1 ? 'Uploaded 1 log.' : `Uploaded ${count} logs.`;
				} finally {
					batch = undefined;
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
		watchNativeListing(() => access().storage, publish);
		statusStore.subscribe(publish);
		relayRobots.subscribe(publish);
		const publishProvider = () => {
			const provider = relayProvider.get();
			const data = {
				provider: provider
					? {
							details: [provider.name, relayDetails(provider)].filter(Boolean).join(', '),
							degraded: provider.degraded === true,
						}
					: null,
				error: relayError.get() ?? null,
			};
			// oxlint-disable-next-line unicorn/require-post-message-target-origin -- Native script handler
			webkit.messageHandlers.relay.postMessage(data);
		};
		relayProvider.subscribe(publishProvider);
		relayError.subscribe(publishProvider);
	}
	cloudSessionStore.subscribe(membershipChanged);
	cloudAccountStore.subscribe(publish);
	teamDefaultsStore.subscribe(publish);
	crashIdentityStore.subscribe(publish);
	settingsStore.subscribe(publish);
	cloudReadyStore.subscribe(publish);
	teamCodecStore.subscribe(publish);
	teamStorageStore.subscribe(() => {
		transfer = undefined;
		statusStore.set({ type: 'no-storage' });
		publish();
	});
	cloudRunsStore.subscribe(publish);
	cloudProjectsStore.subscribe(publish);
	cachedModelsStore.subscribe(publish);
	void loadCloudProjects();
	onDayChange(publish);
	subscribeDashboards(publish);
	closedStore.subscribe(publish);
	membershipChanged();
}
