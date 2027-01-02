// What each agent command does, through the same functions the user's edits use, so they're undoable, saved, and shared
import { getCurrentWindow } from '@tauri-apps/api/window';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import type { Handlers } from '@doglog/dashboards/agent/commands';
import { dashboardHandlers } from '@/agent/dashboard-handlers';
import { requireDashboard } from '@/dashboards/operations';
import { showDashboard } from '@/lib/app-router';
import { extensionHandlers } from '@/agent/extension-handlers';
import { paneHandlers } from '@/agent/pane-handlers';
import { computedHandlers } from '@/agent/computed-handlers';
import { cloudHandlers, openCloudRun } from '@/agent/cloud-handlers';
import { robotHandlers } from '@/agent/robot-handlers';
import { relayHandlers, requireRelayRobot } from '@/agent/relay-handlers';
import { tuningHandlers } from '@/agent/tuning-handlers';
import { type Entry, flushData, getTimeRange, getVisibleEntries } from '@/data/data-store';
import { saveLiveExport } from '@/data/export-live';
import { openLogPath } from '@/data/open-log';
import { openLogUrl } from '@/data/open-log-url';
import { canConnect } from '@/data/connect-target';
import {
	closeSource,
	connect,
	connectRemote,
	getSource,
	getSources,
	type LogSource,
	sourceId,
	sourceList,
	type Sources,
	subscribeSource,
	visibleSources,
} from '@/data/source';
import { sourceData } from '@/data/source-store';
import { getRobotHost } from '@/robot-target';
import { watchSimulatorTarget } from '@/simulator/watch-session';
import { watchAddress } from '@/simulator/target';
import { simulatorTarget } from '@/simulator/settings';
import { robotTargetStore, settingsStore, updateSettings } from '@/settings';
import { defaultThemePreset } from '@doglog/dashboards/theme/choices';
import { getTimeline, seek } from '@/timeline/timeline';

function describeSource() {
	const sources = getSources();
	const list = sourceList(sources);
	flushData();
	const visible = visibleSources(sources);
	const shown = new Set(visible);
	return {
		// oxlint-disable-next-line oxc/no-map-spread -- Each source is described with fields it doesn't have
		sources: list.map((source) => {
			const { hidden: _hidden, ...rest } = source;
			return {
				...rest,
				...(source.type === 'live' && { host: watchAddress(source.host) ?? source.host }),
				id: sourceId(source),
				visible: shown.has(source),
				timeBase: visible[0] === source,
				entries: sourceData(source)?.entries.size ?? 0,
			};
		}),
	};
}

/** Wait until a source is no longer loading or connecting, `undefined` if it closed first */
function waitForSource(done: (sources: Sources) => boolean): Promise<void> {
	return new Promise((resolve) => {
		const check = () => {
			if (done(getSources())) {
				unsubscribe();
				resolve();
			}
		};
		const unsubscribe = subscribeSource(check);
		check();
	});
}

/** Wait for the newest log named `fileName` to finish loading, `undefined` if it closed first */
async function waitForLog(fileName: string): Promise<LogSource | undefined> {
	const find = () => getSources().logs.findLast((log) => log.fileName === fileName);
	await waitForSource(() => find()?.status !== 'loading');
	return find();
}

/** How far the time base was moved from its own clock, agents use its own clock */
function timeBaseOffset(): number {
	const source = getSource();
	return (source && sourceData(source)?.offset) ?? 0;
}

const seconds = (microseconds: number | undefined) => (microseconds === undefined ? null : microseconds / 1_000_000);

function describeTimeline() {
	flushData();
	const range = getTimeRange();
	const { time, live } = getTimeline();
	const offset = timeBaseOffset();
	const own = (value: number | undefined) => seconds(value === undefined ? undefined : value - offset);
	return { time: own(time), start: own(range?.origin), end: own(range?.end), live };
}

function describeSettings() {
	const {
		theme,
		themePreset,
		themeColor,
		highContrast,
		reduceMotion,
		reduceTransparency,
		name,
		robotTarget,
		mediaControls,
		naturalScrolling,
	} = settingsStore.get();
	return {
		theme,
		themePreset: themePreset ?? defaultThemePreset,
		themeColor,
		highContrast,
		reduceMotion,
		reduceTransparency,
		name,
		robotTarget,
		mediaControls,
		naturalScrolling,
	};
}

export const handlers: Handlers = {
	...dashboardHandlers,
	...paneHandlers,
	...extensionHandlers,
	...computedHandlers,
	...cloudHandlers,
	...robotHandlers,
	...tuningHandlers,
	...relayHandlers,

	window_update: async ({ dashboardId, focus }) => {
		if (dashboardId !== undefined) {
			requireDashboard(dashboardId);
			await showDashboard(dashboardId);
		}
		if (STUDIO_DESKTOP && focus === true) {
			const window = getCurrentWindow();
			await window.unminimize();
			await window.show();
			await window.setFocus();
		}
	},

	entry_list: ({ name, kind }) => {
		if (getSource() === undefined) {
			throw new AgentError('No source is open, open a log or connect to the robot with `source_update`.');
		}
		flushData();
		const search = name?.toLowerCase();
		const entries = new Map<string, Entry>();
		for (const { data } of getVisibleEntries()) {
			for (const entry of data.snapshot.list) {
				if (!entries.has(entry.name)) {
					entries.set(entry.name, entry);
				}
			}
		}
		return {
			entries: [...entries.values()]
				.toSorted((a, b) => (a.name < b.name ? -1 : 1))
				.filter(
					(entry) =>
						(search === undefined || entry.name.toLowerCase().includes(search)) &&
						(kind === undefined || entry.kind === kind),
				),
		};
	},

	source_get: () => describeSource(),

	source_update: async (input) => {
		const { url, runId, relayId } = input;
		const path = 'path' in input ? input.path : undefined;
		if ([path, url, runId, relayId, input.host ?? input.port].filter((value) => value !== undefined).length > 1) {
			throw new AgentError('Pass one log, Relay ID, or simulator target.');
		}
		if (input.host !== undefined || input.port !== undefined) {
			await watchSimulatorTarget(input, 'agent').catch((error: unknown) => {
				throw new AgentError(error instanceof Error ? error.message : String(error));
			});
			return describeSource();
		}
		if (relayId !== undefined) {
			await connectRemote(requireRelayRobot(relayId));
			return describeSource();
		}
		if (runId !== undefined) {
			await openCloudRun(runId);
			await waitForSource(({ logs }) => logs.every((log) => log.status !== 'loading'));
			return describeSource();
		}
		if (url !== undefined) {
			let error = '';
			const result = await openLogUrl(url, {
				onError: (message) => {
					error = message;
				},
			});
			if (!result.ok) {
				throw new AgentError(`Couldn't open ${url}: ${result.error.message}`);
			}
			const log = await waitForLog(result.fileName);
			if (log?.status !== 'loaded') {
				throw new AgentError(
					error === '' ? `${url} was closed before it finished loading.` : `Couldn't open ${url}: ${error}`,
				);
			}
			return describeSource();
		}

		if (!STUDIO_DESKTOP || path === undefined) {
			const robotHost = getRobotHost(robotTargetStore.get());
			const simulator = simulatorTarget();
			if (simulator === undefined && robotHost === undefined) {
				throw new AgentError('Check the NetworkTables URL in Simulator settings.');
			}
			const hosts = [robotHost, simulator].filter((host) => host !== undefined);
			// Connecting retries until a server answers, agents are told right away instead
			if (!(await Promise.all(hosts.map((host) => canConnect(host)))).includes(true)) {
				throw new AgentError(`Couldn't reach ${hosts.join(' or ')}. Check that the robot or simulator is running.`);
			}
			await connect(robotHost);
			await waitForSource(({ live }) => live?.status !== 'connecting');
			if (getSources().live === undefined) {
				throw new AgentError('The live session was closed before the connection was made.');
			}
			return describeSource();
		}

		let error = '';
		if (
			!(await openLogPath(path, (message) => {
				error = message;
			}))
		) {
			throw new AgentError(error === '' ? `Couldn't open ${path}.` : `Couldn't open ${path}: ${error}`);
		}
		const log = await waitForLog(path.split(/[/\\]/u).at(-1)!);
		if (log?.status !== 'loaded') {
			throw new AgentError(
				error === '' ? `${path} was closed before it finished loading.` : `Couldn't open ${path}: ${error}`,
			);
		}
		return describeSource();
	},

	source_delete: ({ id }) => {
		const list = sourceList(getSources());
		const sources = id === undefined ? list : list.filter((source) => sourceId(source) === id);
		if (sources.length === 0 && id !== undefined) {
			throw new AgentError(`No source has the ID \`${id}\`, see \`source_get\`.`);
		}
		for (const source of sources) {
			closeSource(source);
		}
	},

	source_export: async ({ path }) => {
		if (!STUDIO_DESKTOP) {
			throw new AgentError('Only the desktop app saves files.');
		}
		try {
			return { path: await saveLiveExport(path) };
		} catch (error) {
			throw new AgentError(error instanceof Error ? error.message : String(error));
		}
	},

	timeline_get: () => describeTimeline(),

	timeline_update: ({ time }) => {
		flushData();
		if (getTimeRange() === undefined) {
			throw new AgentError(
				getSource() === undefined ? 'No source is open, open one with `source_update`.' : 'The source has no data yet.',
			);
		}
		seek(time * 1_000_000 + timeBaseOffset());
		return describeTimeline();
	},

	settings_get: () => describeSettings(),

	settings_update: (changes) => {
		const { robotTarget } = changes;
		if (robotTarget !== undefined && robotTarget.trim() !== '' && getRobotHost(robotTarget) === undefined) {
			throw new AgentError('`robotTarget` must be a team number or an IP address.');
		}
		updateSettings(changes);
		return describeSettings();
	},
};
