import * as Sentry from '@sentry/react';
import { updateSettings } from '@/settings';
import { syncMediaSession } from '@/timeline/media-session';
import { downloadInfo } from './native-download';
import { startAndroidBridge } from './android';
import { entryMetadata } from './native-entries';
import { remoteEvents } from './ios-remote';
import { remoteId } from '@/relay/state';
import { robotDownloads } from './ios-downloads';
import { showCloudRobots } from './ios-robot-projects';
import { paletteControls } from './ios-palette';
import { viewerControls } from './ios-viewer';
import { nativeSourceName } from './native-source-name';
import { resizeControls, syncPanes } from './native-resize';
import { prepareSlide } from '@/panes/native-zoom';
import { maxWidgetEntries } from '@doglog/dashboards/widgets/bindings';
import { getLiveRecording } from '@/data/recording';
import { restoreLive } from '@/data/restore-live';
import { readLiveRecording } from '@/data/export-live';
import { encodeBase64, installSocket, socketEvents } from './ios-socket';
import { getRobotHost } from '@/robot-target';
import { connectToHost, disconnect, startLiveSession } from '@/data/source';
import { getVisibleEntries, flushData } from '@/data/data-store';
import { formatRowValue, formatValueForCopy } from '@/data/format-value';
import { formatEntryType } from '@/data/samples';
import { closeLive, getSource, getSources, moveLog, solo, toggleHidden } from '@/data/source-store';
import { lineUpWithLatestEnable, logOffset } from '@/data/source-line-up';
import { sourceOffsets } from './ios-source-offset';
import { sourceLabels } from '@/sidebar/source-labels';
import { colorPreview, formatStructPreview } from '@/entries/struct-preview';
import { getCursorTime, seek } from '@/timeline/timeline';
import { playbackControls } from './ios-playback';
import { nativeOptions, type EmbedOptions } from './options';

type Commands = {
	options_update: (options: EmbedOptions) => unknown;
	source_create: (source: { id: string; name: string; data: ArrayBuffer }) => unknown;
	source_delete: (source: { id: string }) => unknown;
	dashboard_show: (input: { id: string }) => unknown;
};

/** Sources already have their sample timestamps shifted to the shared clock. Use the top source with this path. */
function visibleEntry(path: string) {
	for (const { data, map } of getVisibleEntries()) {
		const entry = map.get(path);
		if (entry) {
			return { entry, structSchemas: data.structSchemas };
		}
	}
	return undefined;
}

/** Read just the visible rows at one cursor time. No sample yet means no value in the result. */
function entryValues(names: string[]): Record<string, string> {
	const time = getCursorTime();
	const values: Record<string, string> = {};
	if (time === undefined) {
		return values;
	}
	for (const name of names) {
		const row = visibleEntry(name);
		if (!row) {
			continue;
		}
		const { entry, structSchemas } = row;
		const preview = formatStructPreview(entry, time, structSchemas);
		if (preview) {
			values[name] = preview.map(({ label, value }) => `${label}=${value}`).join(' ');
			continue;
		}
		const value = entry.samples.valueAt(time);
		if (value !== undefined) {
			// A console line can be much longer than a phone row.
			const text = colorPreview(entry.type, value, structSchemas) ?? formatRowValue(value).text;
			values[name] = text.length > 80 ? `${text.slice(0, 80)}…` : text;
		}
	}
	return values;
}

/** Read the full value on demand. The row preview may be rounded or show only an array count. */
function entryValueForCopy(path: string) {
	const time = getCursorTime();
	const value = time === undefined ? undefined : visibleEntry(path)?.entry?.samples.valueAt(time);
	return value === undefined ? null : formatValueForCopy(value);
}

function entryDetails(path: string) {
	const entry = visibleEntry(path)?.entry;
	if (!entry) {
		return null;
	}
	return {
		type: formatEntryType(entry.type),
		samples: entry.samples.length,
		metadata: Object.fromEntries(
			Object.entries(entry.metadata).map(([key, value]) => [
				key,
				typeof value === 'string' ? value : JSON.stringify(value),
			]),
		),
	};
}

export function startRenderer(commands: Commands) {
	syncMediaSession();
	startAndroidBridge();
	function updateOptions(options: unknown) {
		const { units, mediaControls, reduceLiveBandwidth, crashIdentity, cloudRobots, ...embed } =
			nativeOptions.parse(options);
		Sentry.setUser(crashIdentity ? { id: crashIdentity.userId } : null);
		Sentry.setTag('cloud.team_id', crashIdentity?.teamId ?? undefined);
		updateSettings({ units, mediaControls, reduceLiveBandwidth });
		showCloudRobots(cloudRobots);
		commands.options_update({
			...embed,
			dashboards: 'editable',
			entryBrowser: false,
			timelineBar: 'hidden',
		});
	}
	// The host and source store assign different IDs. Open log names are unique in the embed.
	const hostIds = new Map<string, string>();
	let hiddenCursor: number | undefined;
	let previousEntries = getVisibleEntries();
	let previousLive = getSources().live;
	let recordingError: string | undefined;
	function snapshot() {
		recordingError = getLiveRecording()?.failure;
		previousEntries = getVisibleEntries();
		previousLive = getSources().live;
		const sources = getSources().logs.map((log) => {
			const { name, detail } = sourceLabels(log);
			return {
				id: hostIds.get(log.fileName)!,
				name,
				detail,
				hidden: log.hidden === true,
				// The time base has none
				hasOffset: log.status === 'loaded' && logOffset(log.id) !== undefined,
			};
		});
		// The source store preserves time between visible sources, but clears it when the last one hides.
		if (!previousLive && sources.length === 0) {
			hiddenCursor = undefined;
		} else if (getSource() && hiddenCursor !== undefined) {
			seek(hiddenCursor);
			hiddenCursor = undefined;
		}
		return {
			sources,
			recordingError: recordingError ?? null,
			live: previousLive ? { ...previousLive, ...sourceLabels(previousLive) } : null,
			entries: entryMetadata(),
			maxWidgetEntries,
		};
	}

	function findLog(id: string) {
		return getSources().logs.find((source) => hostIds.get(source.fileName) === id);
	}

	installSocket();
	let exporting: Blob | undefined;

	Object.assign(window, {
		studio: {
			...playbackControls(),
			downloadInfo,
			pickerEntries: () => entryMetadata(true),
			socketEvents,
			remoteEvents,
			robotDownloads,
			async restore(options: unknown) {
				updateOptions(options);
				await restoreLive();
				flushData();
				return snapshot();
			},
			async exportRecording(compressed: boolean) {
				const { file, name } = await readLiveRecording(compressed);
				exporting = file;
				return { name, size: file.size };
			},
			async recordingChunk(offset: number, length: number) {
				if (!exporting) {
					throw new Error('No export in progress.');
				}
				return encodeBase64(new Uint8Array(await exporting.slice(offset, offset + length).arrayBuffer()));
			},
			endExport() {
				exporting = undefined;
			},
			async connect(target: string, options: unknown) {
				updateOptions(options);
				const host = remoteId(target) === undefined ? getRobotHost(target) : target;
				if (host === undefined || getSources().live) {
					throw new Error('Choose a team number or IPv4 address before connecting.');
				}
				hiddenCursor = undefined;
				startLiveSession(host);
				try {
					await connectToHost(host, 'connecting');
				} catch (error) {
					closeLive();
					throw error;
				}
				return snapshot();
			},
			liveChanges() {
				// WebKit can suspend animation frames while the native entry browser covers the canvas.
				flushData();
				return previousEntries === getVisibleEntries() &&
					previousLive === getSources().live &&
					recordingError === getLiveRecording()?.failure
					? null
					: snapshot();
			},
			entryValues,
			updateOptions,
			entryDetails,
			entryValueForCopy,
			async open(id: string, fileName: string, teamPath: string | null, options: unknown) {
				updateOptions(options);
				const response = await fetch(`/log/${encodeURIComponent(id)}`);
				if (!response.ok) {
					throw new Error(`Couldn't read the selected log (${response.status}).`);
				}
				const data = await response.arrayBuffer();
				const name = nativeSourceName(fileName, teamPath, new Set(getSources().logs.map((log) => log.fileName)));
				await commands.source_create({ id, name, data });
				hostIds.set(name, id);
				return snapshot();
			},
			async sourceAction(
				action: 'toggle' | 'solo' | 'move' | 'close' | 'disconnect' | 'reconnect' | 'lineUp',
				id: string,
				index: number,
			) {
				const log = id === 'live' ? getSources().live : findLog(id);
				if (!log) {
					throw new Error('This source is no longer open.');
				}
				const time = getCursorTime();
				switch (action) {
					case 'toggle':
						toggleHidden(log);
						break;
					case 'solo':
						solo(log);
						break;
					case 'move':
						if (log.type === 'log') {
							moveLog(log.id, index);
						}
						break;
					case 'close':
						if (log.type === 'live') {
							closeLive();
						} else {
							commands.source_delete({ id });
							hostIds.delete(log.fileName);
						}
						break;
					case 'disconnect':
						disconnect();
						break;
					case 'reconnect':
						if (log.type === 'live' && log.status === 'disconnected') {
							if (log.hidden === true) {
								toggleHidden(log);
							}
							await connectToHost(log.host, 'reconnecting');
						}
						break;
					case 'lineUp':
						lineUpWithLatestEnable();
						flushData();
						break;
				}
				if (!getSource() && time !== undefined) {
					hiddenCursor = time;
				}
				return snapshot();
			},

			...sourceOffsets(findLog),
			...resizeControls,
			syncPanes,
			prepareSlide,
			...paletteControls,
			...viewerControls(commands.dashboard_show, updateOptions),
		},
	});
	dispatchEvent(new Event('studio-ready'));
}
