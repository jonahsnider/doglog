import { runMatchLabel } from '@/sync/format';
import { widgetWithBindings } from '@doglog/dashboards/agent/schemas';
import { dashboardName } from '@doglog/dashboards/dashboards/label';
import { panes } from '@doglog/dashboards/panes/layout';
import { cloudClient } from '@/cloud/deployment';
import { cloudAccountStore, cloudReadyStore, cloudScope, cloudSessionStore } from '@/cloud/session';
import { teamCodecStore } from '@/cloud/team-secret';
import { getDashboards, getSharing, subscribeDashboards } from '@/dashboards/dashboards';
import { createStorage } from '@/storage/client';
import { groupBy } from '@/lib/group-by';
import { loadOlderRuns, olderRunsStore, searchRuns } from '@/storage/cloud-runs-fetch';
import { cloudRunsStore, type CloudRuns } from '@/storage/cloud-runs';
import { reachableFromWeb } from '@/storage/connection';
import { isLogFileName } from '@/storage/format';
import { cloudRuns, openableLogs } from '@/storage/runs';
import { teamStorageStore } from '@/storage/team-storage';
import { api } from '../../../cloud/convex/_generated/api.js';
import { exportWidget } from './dashboards';
import { encodeBase64 } from './ios-socket';

declare const webkit: { messageHandlers: { cloudState: { postMessage(state: object): void } } };

function teamDashboards(teamId: string) {
	const scope = cloudScope(teamId);
	return getDashboards().flatMap((dashboard) => {
		if (getSharing(dashboard.id).scope !== scope) {
			return [];
		}
		const panels = panes(dashboard.layout).flatMap(({ widget }) => {
			if (!widget || widget.type === 'notepad') {
				return [];
			}
			const panel = exportWidget(widget);
			return (panel.bindings?.length ?? 0) > 0 && widgetWithBindings.safeParse(panel).success ? [panel] : [];
		});
		return panels.length > 0 ? [{ id: dashboard.id, title: dashboardName(dashboard), panels }] : [];
	});
}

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
		const storage = ready && stored?.teamId === current.id && reachableFromWeb(stored.connection) ? stored : undefined;
		return { current, ready, storage };
	}

	function publish() {
		const account = cloudAccountStore.get();
		const { current, ready, storage } = access();
		if (!storage) {
			transfer = undefined;
		}
		const runs = cloudRunsStore.get();
		const available = runs !== undefined && runs.teamId === storage?.teamId;
		const state = {
			signedIn: account !== null,
			...(account && account.displayName !== null && { account: account.displayName }),
			...(current && { team: current.name }),
			...(current && current.defaults.teamNumber !== null && { teamNumber: current.defaults.teamNumber }),
			ready,
			dashboards: ready && current ? teamDashboards(current.id) : [],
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
	membershipChanged();
}
