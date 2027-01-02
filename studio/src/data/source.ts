import { logFileExtension } from '@doglog/logs/names';
// oxlint-disable max-lines -- Opening logs and connecting the live session share the source state they set up
import type { RecordingDetails } from '../../../packages/extension-sdk/src/parser';
import { hasLogParser, parsersReady, watchParser, type ParserSession } from '@/extensions/log-parsers';
import { loadWithParsers } from '@/extensions/load-parser';
import { iosCloud } from '@/embed/mode';
import { trackDirectRobot } from '@/relay/direct';
import { lastRelayTarget, remoteId, remoteHost, relaySupported, type RelayRobot } from '@/relay/state';
import { showHootNotice } from '@/components/hoot-notice-handle';
import { isHootFile } from '@/data/hoot';
import { toastManager } from '@/components/toast';
import { canConnect, findConnectTarget, findReachable, isSourceTarget } from '@/data/connect-target';
import type { DataSet } from '@/data/data-set';
import { createDataSet, flushData } from '@/data/data-store';
import { loadDevLog, saveDevLog } from '@/data/dev-log';
import type { LiveStatus } from '@/data/live-source';
import {
	type FetchingLog,
	isWpilog,
	loadLog,
	loadLogStream,
	type LogInput,
	type LogStreamHandle,
	type LoadLogCallbacks,
} from '@/data/log-source';
import type { RestoredLog } from '@/data/log-worker';
import { waitForRobotConnection } from '@/data/robot-connection';
import { switchHistory } from './simulator-history';
import { recordLive } from '@/data/recording';
import {
	closeLive,
	closeLog,
	closeSource,
	getLogEntry,
	getSource,
	getSources,
	type LiveSource,
	type LogSource,
	logProgressStore,
	moveLog,
	revealLog,
	solo,
	type Source,
	sourceId,
	sourceList,
	sourceName,
	type Sources,
	sourcesStore,
	sourceState,
	subscribeSource,
	toggleHidden,
	updateLog,
	updateSources,
	useLogProgress,
	useSource,
	useSources,
	visibleSources,
} from '@/data/source-store';
import { lineUpLog, setLiveLineUp, watchLiveLineUp } from '@/data/source-line-up';
import { createId } from '@doglog/dashboards/lib/random-id';
import { selectSession, sessionHost, sessionName, simulatorSessions } from '@/simulator/session';
import { isSimulator, isRemoteSimulator, watchAddress } from '@/simulator/target';
import { getRobotHost } from '@/robot-target';
import { robotTargetStore } from '@/settings';
import { simulatorTarget } from '@/simulator/settings';
import { formatRoughDuration, formatTime, goLive } from '@/timeline/timeline';

export {
	closeLive,
	closeLog,
	closeSource,
	getLogEntry,
	getSource,
	getSources,
	type LiveSource,
	type LogSource,
	moveLog,
	solo,
	type Source,
	sourceId,
	sourceList,
	sourceName,
	type Sources,
	subscribeSource,
	toggleHidden,
	useLogProgress,
	useSource,
	useSources,
	visibleSources,
};

/** Ignores a stream's chunks, see `openLogStream()` */
const ignore = () => {};

/** The log loading most recently, whose progress the timeline shows */
let progressLog: string | undefined;

/** Shared callbacks and source-state setup for both whole-file and streaming log loads */
function startLogLoad(options: {
	name: string;
	initialProgress: number | undefined;
	run?: LogSource['run'];
	cancelable?: boolean;
	devFile?: File | false;
	onError?: (message: string) => void;
	onRecordingId?: (id: string) => void;
}) {
	const { name, initialProgress, cancelable, onError } = options;
	let { devFile = false } = options;
	const id = createId();
	let data = createDataSet();
	sourceState.logData.set(id, data);
	progressLog = id;
	logProgressStore.set(initialProgress);
	const log: LogSource = { type: 'log', id, fileName: name, run: options.run, status: 'loading', cancelable };
	updateSources({ logs: [...sourcesStore.get().logs, log] });

	let finished = false;
	const isActive = () => !finished && sourceState.logData.get(id) === data;
	let details: RecordingDetails | undefined;
	const callbacks: LoadLogCallbacks = {
		onDetails(value) {
			details = value;
		},
		onWarning(message) {
			if (isActive()) {
				toastManager.add({ type: 'warning', title: name, description: message });
			}
		},
		onProgress: (progress: number | undefined) => {
			if (isActive() && progressLog === id) {
				logProgressStore.set(progress);
			}
		},
		onLoaded: (unread, _restored, recovered) => {
			if (!isActive()) {
				return;
			}
			finished = true;
			if (options.run?.id && details) {
				const idOfRun = options.run.id;
				const supplied = details;
				void import('@/storage/cloud-runs').then(({ supplyRunDetails }) => supplyRunDetails(idOfRun, supplied));
			}
			flushData();
			data.publish();
			lineUpLog(id);
			updateLog(id, { status: 'loaded', cancelable: undefined, unread });
			if (devFile !== false) {
				void saveDevLog(devFile);
			}
			if (recovered) {
				toastManager.add({
					type: 'warning',
					title: `Recovered samples in ${name}`,
					description:
						'Some samples appeared before their entry definitions. Studio decoded them using definitions found later in the file.',
				});
			}
			if (unread !== undefined) {
				toastManager.add({
					type: 'warning',
					title: `${name} is corrupted`,
					description: `The last ${unread.percent}% of the file is unreadable, an estimated ${formatRoughDuration(unread.duration)} after ${formatTime(unread.after, 0)}.`,
				});
			}
		},
		onError: (message: string) => {
			if (!isActive()) {
				return;
			}
			finished = true;
			closeLog(id);
			toastManager.add({ type: 'error', title: `Couldn't open ${name}`, description: message });
			onError?.(message);
		},
		onRecordingId: (recordingId) => {
			if (sourceState.logData.has(id)) {
				updateLog(id, { recordingId: recordingId ?? null });
			}
			if (recordingId !== undefined) {
				options.onRecordingId?.(recordingId);
			}
		},
	};
	return {
		id,
		data,
		callbacks,
		isActive,
		retry: () => {
			data = createDataSet();
			sourceState.logData.set(id, data);
			flushData();
			return data;
		},
		markFinished: () => (finished = true),
		keepForDev: (file: File | false) => (devFile = file),
	};
}

/** The open log with this file name, so opening it again shows it and points it out instead of reading it again */
function openLogNamed(name: string): LogSource | undefined {
	return sourcesStore.get().logs.find((log) => log.fileName === name);
}

/** The format of a log's contents, or why it can't be opened */
async function checkLog(name: string, contents: File | ArrayBuffer): Promise<'wpilog' | 'revlog' | { error: string }> {
	const size = contents instanceof File ? contents.size : contents.byteLength;
	if (size === 0) {
		// Ex. a log the robot lost power right after creating
		return { error: "It's empty." };
	}
	try {
		if (await isWpilog(contents)) {
			return 'wpilog';
		}
	} catch (error) {
		if (error instanceof DOMException && error.name === 'NotReadableError') {
			return { error: 'Check that you still have permission to read the file, then open it again.' };
		}
		throw error;
	}
	const extension = logFileExtension.exec(name)?.[1]?.toLowerCase();
	return extension === 'revlog' ? extension : { error: 'No installed parser recognizes this recording.' };
}

/** Keep a copy for dev reloads before the worker takes ownership of the buffer */
const devCopy = (name: string, contents: File | ArrayBuffer) =>
	import.meta.env.DEV && (contents instanceof File ? contents : new File([contents], name));

/**
 * Open a local log and add it to the window's sources. Returns whether the file started loading and transferred its
 * buffer, if any, or was already open. `onError` gets why it couldn't be opened, and `onRecordingId` what identifies the
 * file's contents, unless a log with its name was already open.
 */
export async function openLog(
	input: LogInput,
	onError?: (message: string) => void,
	onRecordingId?: (id: string) => void,
): Promise<boolean> {
	const { name } = input;
	await parsersReady();
	if (hasLogParser(name)) {
		const pending = openPendingLog(name, onError, undefined, onRecordingId);
		if (pending) {
			await pending.load(input instanceof File ? input : input.contents);
		}
		return pending !== null;
	}
	if (isHootFile(name)) {
		showHootNotice(onError);
		return false;
	}
	const open = openLogNamed(name);
	if (open !== undefined) {
		revealLog(open.id);
		return true;
	}
	const contents = input instanceof File ? input : input.contents;
	const format = await checkLog(name, contents);
	if (typeof format === 'object') {
		toastManager.add({ type: 'error', title: `Couldn't open ${name}`, description: format.error });
		onError?.(format.error);
		return false;
	}
	// Opened again while checking it
	const opened = openLogNamed(name);
	if (opened !== undefined) {
		revealLog(opened.id);
		return true;
	}

	const { id, data, callbacks } = startLogLoad({
		name,
		initialProgress: 0,
		devFile: devCopy(name, contents),
		onError,
		onRecordingId,
	});
	sourceState.stopLog.set(id, loadLog(contents, data, callbacks, { format }));
	return true;
}

/**
 * Show a log in the sources while its contents load. Returns `null` for blocked files and `undefined` when a log
 * with the same name is already open. Otherwise, `load` checks the contents and starts parsing, and `fail` closes
 * the log and shows the error. Both do nothing once the user closes the log.
 */
export function openPendingLog(
	name: string,
	onError?: (message: string) => void,
	run?: LogSource['run'],
	onRecordingId?: (id: string) => void,
):
	| {
			id: string;
			load: (contents: ArrayBuffer | File) => Promise<boolean>;
			fail: (message: string) => void;
			stream: (input: ReadableStream<Uint8Array<ArrayBuffer>>, size: number | undefined, onCancel: () => void) => void;
	  }
	| undefined
	| null {
	if (isHootFile(name) && !hasLogParser(name)) {
		showHootNotice(onError);
		return null;
	}
	const open = openLogNamed(name);
	if (open !== undefined) {
		if (run && !open.run) {
			updateLog(open.id, { run });
		}
		revealLog(open.id);
		return undefined;
	}
	const { id, data, callbacks, isActive, keepForDev, retry } = startLogLoad({
		name,
		initialProgress: undefined,
		onError,
		run,
		onRecordingId,
	});
	function loaded(session: ParserSession, file: File) {
		if (!session.development) {
			return;
		}
		let cancel: (() => void) | undefined;
		const { key, id: parserId } = session;
		const stopWatch = watchParser(session.development, () => {
			cancel?.();
			const next = createDataSet();
			cancel = loadWithParsers(
				name,
				file,
				next,
				{
					onLoaded() {
						const current = sourceState.logData.get(id);
						if (current) {
							next.shift(current.offset);
							next.publish();
							sourceState.logData.set(id, next);
							updateLog(id, { status: 'loaded' });
							flushData();
						}
					},
					onProgress: () => {},
					onError: (message) => {
						toastManager.add({ type: 'error', title: `Couldn't reload ${name}`, description: message });
					},
				},
				() => {},
				{ preferred: { key, id: parserId } },
			);
		});
		sourceState.stopLog.set(id, () => {
			stopWatch();
			cancel?.();
		});
	}
	function parse(input: File | ReadableStream<Uint8Array<ArrayBuffer>>, onCancel?: () => void) {
		if (!isActive()) {
			onCancel?.();
			return;
		}
		updateLog(id, { cancelable: true });
		const stop = loadWithParsers(
			name,
			input,
			data,
			{
				...callbacks,
				onLoaded(...args) {
					sourceState.stopLog.delete(id);
					callbacks.onLoaded(...args);
				},
			},
			() => closeLog(id),
			{ loaded, retry },
		);
		sourceState.stopLog.set(id, () => {
			stop();
			if (isActive()) {
				onCancel?.();
			}
		});
	}
	return {
		id,
		stream(input, size, onCancel) {
			if (size === undefined || size <= 0) {
				parse(input, onCancel);
				return;
			}
			let received = 0;
			parse(
				input.pipeThrough(
					new TransformStream({
						transform(chunk, target) {
							received += chunk.length;
							callbacks.onProgress(Math.min(1, received / size));
							target.enqueue(chunk);
						},
						flush() {
							if (received < size) {
								throw new Error('Download ended early (connection interrupted).');
							}
						},
					}),
				),
				onCancel,
			);
		},
		load: async (contents) => {
			await parsersReady();
			if (hasLogParser(name)) {
				const file = contents instanceof File ? contents : new File([contents], name);
				if (import.meta.env.DEV) {
					keepForDev(file);
				}
				parse(file);
				return true;
			}
			const format = await checkLog(name, contents);
			if (typeof format === 'object') {
				callbacks.onError(format.error);
				return false;
			}
			if (isActive()) {
				keepForDev(devCopy(name, contents));
				callbacks.onProgress(0);
				sourceState.stopLog.set(id, loadLog(contents, data, callbacks, { format }));
			}
			return true;
		},
		fail: callbacks.onError,
	};
}

/**
 * Add a download after validating its headers. The caller feeds chunks until it finishes or fails.
 */
export function openLogStream(options: {
	name: string;
	totalBytes: number | undefined;
	onCancel: () => void;
	onError?: (message: string) => void;
}): Omit<LogStreamHandle, 'stop'> & { id: string; isActive: () => boolean } {
	const { name, totalBytes, onCancel, onError } = options;
	const open = openLogNamed(name);
	if (open !== undefined) {
		// Already downloaded, point it out instead
		revealLog(open.id);
		onCancel();
		return { id: open.id, isActive: () => false, push: ignore, finish: ignore, fail: ignore };
	}
	const initialProgress = totalBytes !== undefined && totalBytes > 0 ? 0 : undefined;
	const { id, data, callbacks, isActive, markFinished } = startLogLoad({
		name,
		initialProgress,
		cancelable: true,
		onError,
	});
	const stream = loadLogStream(data, totalBytes, callbacks);
	sourceState.stopLog.set(id, () => {
		stream.stop();
		if (isActive()) {
			markFinished();
			onCancel();
		}
	});
	return {
		id,
		isActive,
		push: (chunk, downloadedBytes) => {
			if (isActive()) {
				stream.push(chunk, downloadedBytes);
			}
		},
		finish: () => {
			if (isActive()) {
				stream.finish();
			}
		},
		fail: (message) => {
			if (isActive()) {
				stream.fail(message);
			}
		},
	};
}

/**
 * Add a log the worker is downloading to the window's sources, see `fetchLogInWorker()`. Returns its ID, or the ID of the
 * open log with its name, which is shown and pointed out instead.
 */
export function openFetchedLog(log: FetchingLog, onError?: (message: string) => void): string {
	const open = openLogNamed(log.fileName);
	if (open !== undefined) {
		// Already downloaded, point it out instead
		revealLog(open.id);
		log.stop();
		return open.id;
	}
	const initialProgress = log.totalBytes !== undefined && log.totalBytes > 0 ? 0 : undefined;
	const { id, data, callbacks } = startLogLoad({ name: log.fileName, initialProgress, cancelable: true, onError });
	sourceState.stopLog.set(id, log.attach(data, callbacks));
	return id;
}

/** Open the log from the `log` search parameter, or reopen the one that was open before the page reloaded. Only call this in dev. */
export async function reopenDevLog(): Promise<void> {
	const file = await loadDevLog();
	// Keep a source chosen while loading, ex. the log the desktop app was launched with
	if (file !== undefined && sourcesStore.get().logs.length === 0) {
		await openLog(file);
	}
}

/** Update the live session's host and status, keeping whether it's hidden */
function setLive(host: string, status: LiveStatus): void {
	updateSources({ live: { ...sourcesStore.get().live, type: 'live', host, status } });
}

export async function connectRemote(robot: RelayRobot) {
	if (!relaySupported || !robot.enabled) {
		return;
	}
	const host = remoteHost(robot);
	const live = sourcesStore.get().live;
	lastRelayTarget.set(robot.id);
	if (iosCloud) {
		(await import('@/embed/ios-remote')).requestIosRemote(host);
		return;
	}
	if (live && remoteId(live.host) === robot.id) {
		if (live.status === 'disconnected') {
			sourceState.liveGeneration++;
			await connectToHost(host, 'reconnecting');
		}
		return;
	}
	startLiveSession(host);
	await connectToHost(host, 'connecting');
}

/** Connect the live session to its chosen source, adding to its data. */
export async function connectToHost(host: string, status: LiveStatus): Promise<void> {
	setLive(host, status);
	const requestedAt = sourceState.liveGeneration;
	if (host.startsWith('relay:')) {
		const [{ connectLive }, open] = await Promise.all([
			import('@/data/live-source'),
			import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1'
				? import('@/embed/ios-remote').then((m) => m.openIosRemote)
				: import('@/relay/manager').then((m) => m.openRemote),
		]);
		const data = sourceState.liveData;
		if (requestedAt !== sourceState.liveGeneration || !data) {
			return;
		}
		const nt = open(host, () => {
			if (requestedAt === sourceState.liveGeneration) {
				disconnect();
			}
		});
		sourceState.stopLive = connectLive(nt, data, recordLive(host), (state) => setLive(host, state));
		return;
	}
	let address = watchAddress(host) ?? host;
	if (sessionName(host) !== undefined) {
		const sessions = STUDIO_DESKTOP ? await simulatorSessions().catch(() => []) : [];
		if (requestedAt !== sourceState.liveGeneration) {
			return;
		}
		const session = sessions.find((candidate) => sessionHost(candidate) === host);
		if (!session) {
			setLive(host, 'disconnected');
			return;
		}
		address = selectSession(session).ntUrl;
	}
	if (!isSimulator(host)) {
		await waitForRobotConnection();
		if (sourceState.liveGeneration !== requestedAt) {
			return;
		}
	}
	const [{ connectLive }, { openNt, systemcorePort, driverStationPort }] = await Promise.all([
		import('@/data/live-source'),
		import('@/nt/client'),
	]);
	// A robot may be a Systemcore, whose own server has its diagnostics, and is up while robot code isn't running
	const [nt, systemcoreNt] = await Promise.all([
		openNt(address),
		isSimulator(host) ? undefined : openNt(host, systemcorePort),
	]);
	const data = sourceState.liveData;
	if (sourceState.liveGeneration !== requestedAt || data === undefined) {
		// Replaced while loading
		nt.close();
		systemcoreNt?.close();
		return;
	}
	const recording = STUDIO_SYSTEMCORE ? undefined : recordLive(host);
	let robotCodeStatus: LiveStatus = status;
	let systemcoreConnected = false;
	// A DS can be running even when the robot is unreachable. Wait for the session's recording clock.
	let driverStationPending = !isSimulator(host) && import.meta.env.VITE_DOGLOG_IOS_RENDERER !== '1';
	let stopDriverStation: (() => void) | undefined;
	const startDriverStation = async () => {
		driverStationPending = false;
		const ds = await openNt('127.0.0.1', driverStationPort);
		if (sourceState.liveGeneration !== requestedAt) {
			ds.close();
			return;
		}
		stopDriverStation = connectLive(ds, data, recording, undefined, 'ds');
	};
	const update = () => {
		if (driverStationPending && (robotCodeStatus === 'connected' || systemcoreConnected)) {
			void startDriverStation();
		}
		// A robot without Systemcore never connects to it, so it's only mentioned once it did
		setLive(host, robotCodeStatus !== 'connected' && systemcoreConnected ? 'no-robot-code' : robotCodeStatus);
	};
	const stopIdentity =
		STUDIO_SYSTEMCORE || isSimulator(host) || import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1'
			? undefined
			: trackDirectRobot(nt, host);
	const stopRobotCode = connectLive(nt, data, recording, (liveStatus) => {
		if (sessionName(host) !== undefined && robotCodeStatus === 'connected' && liveStatus === 'reconnecting') {
			// A session's ports are valid only for the lifetime of its robot.
			queueMicrotask(() => {
				if (requestedAt === sourceState.liveGeneration) {
					disconnect();
				}
			});
			return;
		}
		robotCodeStatus = liveStatus;
		update();
	});
	const stopSystemcore =
		systemcoreNt &&
		connectLive(
			systemcoreNt,
			data,
			recording,
			(liveStatus) => {
				systemcoreConnected = liveStatus === 'connected';
				update();
			},
			'systemcore',
		);
	sourceState.stopLive = () => {
		stopIdentity?.();
		stopRobotCode();
		stopSystemcore?.();
		stopDriverStation?.();
	};
}

/** Stop reconnecting the live session, keeping its data. A session that never connected is closed, since it has no data. */
export function disconnect(): void {
	const { live } = sourcesStore.get();
	if (live === undefined || live.status === 'disconnected') {
		return;
	}
	if (sourceState.liveData?.start === undefined) {
		closeLive();
		return;
	}
	sourceState.liveGeneration++;
	sourceState.stopLive?.();
	sourceState.stopLive = undefined;
	setLive(live.host, 'disconnected');
}

/** Start a live source, resuming its history when returning to a watched simulator run. */
export function startLiveSession(host: string): void {
	sourceState.liveGeneration++;
	sourceState.stopLive?.();
	sourceState.stopLive = undefined;
	const resumed = switchHistory(host);
	sourceState.liveData = resumed ?? createDataSet();
	setLiveLineUp('data');
	updateSources({ live: { type: 'live', host, status: 'connecting', waitingForData: !resumed } });
	if (resumed) {
		watchLiveLineUp();
	}
	if (getSource()?.type === 'live') {
		goLive();
	}
}

/**
 * Connect the live session to the robot at `robotHost` if it's reachable, otherwise to the simulator.
 * Keeps trying both until one is reachable, only tries the simulator without a robot host.
 * A live session is kept, and reconnected if it was disconnected, unless this would connect to another target that's reachable.
 */
export async function connect(
	robotHost: string | undefined,
	simulator = simulatorTarget(),
	cancelBeforeConnected?: AbortSignal,
): Promise<void> {
	if (!STUDIO_SYSTEMCORE && simulator === undefined && robotHost === undefined) {
		toastManager.add({ type: 'error', title: 'Check the NetworkTables URL in Simulator settings' });
		return;
	}
	if (cancelBeforeConnected?.aborted ?? false) {
		return;
	}
	const { live } = sourcesStore.get();
	if (live !== undefined && live.status !== 'connecting') {
		const target = await findConnectTarget(robotHost, simulator);
		// Also skipped when the session changed while checking, ex. it reconnected
		if ((cancelBeforeConnected?.aborted ?? false) || sourcesStore.get().live !== live) {
			return;
		}
		if (isSourceTarget(live, target, simulator)) {
			if (live.status === 'disconnected') {
				sourceState.liveGeneration++;
				void connectToHost(live.host, 'reconnecting');
			}
			return;
		}
	}

	const hosts = STUDIO_SYSTEMCORE ? [location.hostname] : [robotHost, simulator].filter((host) => host !== undefined);
	startLiveSession(hosts.join(' or '));
	const generation = sourceState.liveGeneration;
	cancelBeforeConnected?.addEventListener('abort', () => {
		if (sourceState.liveGeneration === generation && sourceState.liveData?.start === undefined) {
			closeLive();
		}
	});
	// Stopped when the live session is replaced or closed
	sourceState.stopLive = findReachable(
		hosts,
		(host) => void connectToHost(host, 'connecting'),
		() => {
			// Retrying can't help until the user changes the browser's settings, and the session has no data yet
			closeLive();
			toastManager.add({
				type: 'error',
				title: robotHost === undefined ? 'Can’t connect to the simulator' : 'Can’t connect to the robot or simulator',
				description:
					simulator !== undefined && isRemoteSimulator(simulator)
						? 'Check the simulator URL in Settings. Use wss:// for secure connections.'
						: 'Allow local network access in your browser’s site settings, or open Studio on desktop.',
			});
		},
	);
}

/** Apply a simulator address edit in this window without discarding a live recording for an unreachable server. */
export async function switchSimulator(): Promise<void> {
	const { live } = sourcesStore.get();
	const host = simulatorTarget();
	if (!live || live.status === 'disconnected' || host === undefined || live.host === host) {
		return;
	}
	if (live.status === 'connecting' && live.host.includes(' or ')) {
		await connect(getRobotHost(robotTargetStore.get()), host);
		return;
	}
	if (!isSimulator(live.host) || watchAddress(live.host) !== undefined || sessionName(live.host) !== undefined) {
		return;
	}
	if (live.status === 'connecting') {
		await connect(undefined, host);
		return;
	}
	const generation = sourceState.liveGeneration;
	const reachable = await canConnect(host);
	if (generation !== sourceState.liveGeneration || simulatorTarget() !== host) {
		return;
	}
	if (!reachable) {
		toastManager.add({
			type: 'error',
			title: 'Can’t reach the new simulator',
			description: 'Kept the current live session. Choose Connect to try again.',
		});
		return;
	}
	startLiveSession(host);
	await connectToHost(host, 'connecting');
}

/** Add a live session restored from its recording, see `@/data/restore-live`. `false` if one was started first. */
export function restoreLiveSession(data: DataSet, { host, disconnected }: RestoredLog): boolean {
	if (sourcesStore.get().live !== undefined) {
		return false;
	}
	sourceState.liveData = data;
	setLiveLineUp('data');
	updateSources({ live: { type: 'live', host, status: 'disconnected', waitingForData: data.end === undefined } });
	watchLiveLineUp();
	if (!disconnected) {
		void connectToHost(host, 'reconnecting');
	}
	return true;
}
