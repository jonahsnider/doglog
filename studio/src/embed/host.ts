// oxlint-disable max-lines -- The embed's connection to its host page and every host command share its state
// Connects the embed page to the page that framed it and runs its commands, see the embedding spec
import type { RegisteredRouter } from '@tanstack/react-router';
import {
	type CommandMessage,
	type ConnectReply,
	type EmbedCommands,
	type EmbedEvents,
	type EventMessage,
	messageTag,
	protocolVersion,
	type ReadyMessage,
	type ReplyMessage,
	timeAt,
} from '@team581/doglog-studio-embed';
import * as z from 'zod';
import { AgentError } from '@doglog/dashboards/agent/agent-error';
import { currentDashboard } from '@/commands/dashboard-commands';
import { getDashboard, subscribeDashboards } from '@/dashboards/dashboards';
import { flushData, getTimeRange, subscribeData } from '@/data/data-store';
import { openLogUrl } from '@/data/open-log-url';
import { closeLog, getSource, getSources, type LogSource, moveLog, openLog, subscribeSource } from '@/data/source';
import { lineUpLog, setLogOffset } from '@/data/source-line-up';
import { sourceData, sourceId } from '@/data/source-store';
import { changedDashboards, embedDashboardSchema, setHostDashboards } from '@/embed/dashboards';
import { type EmbedOptions, embedOptionsSchema, embedOptionsStore, isHostControlled } from '@/embed/options';
import { type Settings, settingsStore, updateSettings } from '@/settings';
import { getTimeline, setHostPlayback, subscribeTimeline } from '@/timeline/timeline';
import { type UpdateState, watchUpdate } from '@/updater';

const playbackSchema = z.strictObject({
	time: z.number(),
	playing: z.boolean(),
	rate: z.number().positive(),
});

/** Whether `A` and `B` are the same type */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- Comparing how each type checks `T` is the point
type Same<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/**
 * Checks at compile time that each command's schema accepts exactly what the host package sends. Dashboards are left
 * out, their layouts are checked against Studio's widgets, which the package types loosely so hosts can use new ones.
 */
function protocolSchemas<Schemas extends Record<keyof EmbedCommands, z.ZodType>>(
	schemas: Schemas & {
		[Command in Exclude<keyof EmbedCommands, 'dashboards_set'>]: Same<
			z.input<Schemas[Command]>,
			EmbedCommands[Command]
		> extends true
			? unknown
			: `The schema doesn't match the host package's \`${Command}\``;
	},
): Schemas {
	return schemas;
}

const commandSchemas = protocolSchemas({
	options_update: embedOptionsSchema,
	dashboards_set: z.strictObject({ dashboards: z.array(embedDashboardSchema) }),
	dashboard_show: z.strictObject({ id: z.string() }),
	source_create: z.strictObject({
		id: z.string().min(1),
		name: z.string().min(1).optional(),
		url: z.string().min(1).optional(),
		data: z.union([z.instanceof(Blob), z.instanceof(ArrayBuffer)]).optional(),
		offset: z.number().optional(),
	}),
	source_update: z.strictObject({ id: z.string(), offset: z.number().nullable() }),
	source_delete: z.strictObject({ id: z.string() }),
	source_order: z.strictObject({ ids: z.array(z.string()) }),
	timeline_update: playbackSchema,
	update_apply: z.strictObject({}),
});

type CommandName = keyof typeof commandSchemas;

let port: MessagePort | undefined;
let router: RegisteredRouter | undefined;

function emit<Event extends keyof EmbedEvents>(event: Event, data: EmbedEvents[Event]): void {
	const message: EventMessage = { type: 'event', event, data };
	port?.postMessage(message);
}

// Sources

type HostSource = {
	/** The log's ID in the window's sources once it's open */
	logId?: string;
	/** Seconds added to the source's own timestamps to put them on the time base's clock, lined up automatically without one */
	offset: number | undefined;
};

/** The host's sources by its IDs */
const hostSources = new Map<string, HostSource>();
/** The host's order of its sources, the first is the time base */
let hostOrder: string[] = [];

/** Wait for the newest log named `fileName` to stop loading, `undefined` if it closed first */
function waitForLog(fileName: string): Promise<LogSource | undefined> {
	const find = () => getSources().logs.findLast((log) => log.fileName === fileName);
	return new Promise((resolve) => {
		const check = () => {
			if (find()?.status !== 'loading') {
				unsubscribe();
				resolve(find());
			}
		};
		const unsubscribe = subscribeSource(check);
		check();
	});
}

/** Put the sources in the host's order and move the ones it gave offsets */
function arrangeSources(): void {
	const ids = hostOrder.flatMap((id) => {
		const logId = hostSources.get(id)?.logId;
		return logId === undefined ? [] : [logId];
	});
	for (const [index, id] of ids.entries()) {
		moveLog(id, index);
	}
	for (const { logId, offset } of hostSources.values()) {
		if (logId !== undefined && offset !== undefined) {
			setLogOffset(logId, offset * 1_000_000);
		}
	}
}

function isOpenedByHost(logId: string): boolean {
	return [...hostSources.values()].some((source) => source.logId === logId);
}

async function createSource({
	id,
	name,
	url,
	data,
	offset,
}: z.output<(typeof commandSchemas)['source_create']>): Promise<void> {
	if (hostSources.has(id)) {
		throw new AgentError(`There's already a source with the ID \`${id}\`.`);
	}
	if ((url === undefined) === (data === undefined)) {
		throw new AgentError('Give a source either `url` or `data`.');
	}
	const source: HostSource = { offset };
	hostSources.set(id, source);
	const fail = (message: string): never => {
		if (hostSources.get(id) === source) {
			hostSources.delete(id);
		}
		emit('source', { id, status: 'error', error: message });
		throw new AgentError(message);
	};
	emit('source', { id, status: 'loading' });

	let error = '';
	const onError = (message: string) => {
		error = message;
	};
	let fileName: string;
	if (data === undefined) {
		const result = await openLogUrl(url!, { onError });
		if (!result.ok) {
			return fail(`Couldn't open ${url}: ${result.error.message}`);
		}
		if (isOpenedByHost(result.id)) {
			return fail(`Another source is already ${result.fileName}.`);
		}
		({ fileName } = result);
	} else {
		if (name === undefined) {
			return fail('Give a source with `data` a `name`, ex. `qual12.wpilog`.');
		}
		if (getSources().logs.some((log) => log.fileName === name)) {
			return fail(`Another source is already ${name}.`);
		}
		const contents = data instanceof Blob ? await data.arrayBuffer() : data;
		if (!(await openLog({ name, contents }, onError))) {
			return fail(`Couldn't open ${name}${error === '' ? '.' : `: ${error}`}`);
		}
		fileName = name;
	}

	const log = await waitForLog(fileName);
	if (hostSources.get(id) !== source) {
		// Removed by the host while it loaded
		if (log) {
			closeLog(log.id);
		}
		return undefined;
	}
	if (log?.status !== 'loaded') {
		return fail(error === '' ? `${fileName} was closed before it finished loading.` : error);
	}
	source.logId = log.id;
	arrangeSources();
	emit('source', { id, status: 'loaded' });
	return undefined;
}

function requireSource(id: string): HostSource {
	const source = hostSources.get(id);
	if (!source) {
		throw new AgentError(`There's no source with the ID \`${id}\`.`);
	}
	return source;
}

// Time

/** How far (µs) the time base was moved from its own clock, the host uses its own clock */
function timeBaseOffset(): number {
	const source = getSource();
	return (source && sourceData(source)?.offset) ?? 0;
}

/** The host's last playback state, and when it came, applied again once there's data or the time base changes */
let hostPlayback: { state: z.output<typeof playbackSchema>; at: number } | undefined;
/** Set while applying the host's playback, so it isn't sent back */
let applyingHost = false;

function applyHostPlayback(): void {
	if (hostPlayback === undefined || getTimeRange() === undefined) {
		return;
	}
	const { state, at } = hostPlayback;
	applyingHost = true;
	try {
		setHostPlayback({
			time: timeAt(state, at, performance.now()) * 1_000_000 + timeBaseOffset(),
			playing: state.playing,
			rate: state.rate,
		});
	} finally {
		applyingHost = false;
	}
}

function sendPlayback(): void {
	const { time, playback, playbackRate } = getTimeline();
	if (time !== undefined) {
		emit('playback', {
			time: (time - timeBaseOffset()) / 1_000_000,
			playing: playback === 'playing',
			rate: playbackRate,
		});
	}
}

/** Sends playback changes in `shared` cursor control, see the embedding spec's playback state */
function watchPlayback(): void {
	let last = '';
	subscribeTimeline(() => {
		const { playback, playbackRate, seekRevision } = getTimeline();
		const key = `${playback} ${playbackRate} ${seekRevision}`;
		if (key === last) {
			return;
		}
		last = key;
		if (!applyingHost && !isHostControlled()) {
			sendPlayback();
		}
	});
	// Corrections while playing, so the host doesn't drift
	setInterval(() => {
		if (!isHostControlled() && getTimeline().playback === 'playing') {
			sendPlayback();
		}
	}, 500);
}

/** Sends the time base's range when it changes, and applies the host's playback once there's data */
function watchTimeRange(): void {
	let last: string | undefined;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let timeBase: string | undefined;
	const check = () => {
		timer = undefined;
		flushData();
		const range = getTimeRange();
		const offset = timeBaseOffset();
		const data = range && { start: (range.origin - offset) / 1_000_000, end: (range.end - offset) / 1_000_000 };
		const key = JSON.stringify(data ?? null);
		if (key !== last) {
			last = key;
			emit('timerange', data ?? null);
		}
		const source = getSource();
		const base = source && sourceId(source);
		if (range !== undefined && base !== timeBase) {
			timeBase = base;
			applyHostPlayback();
		}
	};
	// Loading logs change their range often, sent at most a few times a second
	const schedule = () => {
		timer ??= setTimeout(check, 200);
	};
	subscribeData(schedule);
	subscribeSource(schedule);
}

// Options

const defaultSettings = settingsStore.get();

function applyOptions(options: EmbedOptions): void {
	embedOptionsStore.set(options);
	const settings: Partial<Settings> = {
		theme: options.theme ?? defaultSettings.theme,
		themePreset: options.themePreset ?? null,
		themeColor: options.themeColor ?? defaultSettings.themeColor,
		highContrast: options.highContrast ?? defaultSettings.highContrast,
		visualizationPalette: options.visualizationPalette ?? defaultSettings.visualizationPalette,
		reduceMotion: options.reduceMotion ?? defaultSettings.reduceMotion,
		naturalScrolling: options.naturalScrolling ?? defaultSettings.naturalScrolling,
		timelineAlerts: options.timelineAlerts ?? defaultSettings.timelineAlerts,
		timelineCompress: options.timelineCompress ?? defaultSettings.timelineCompress,
		timelineShifts: options.timelineShifts ?? defaultSettings.timelineShifts,
		// Embeds can't connect to robots, so the team colors preset is the only use of the team number
		robotTarget: options.teamNumber === undefined ? '' : String(options.teamNumber),
	};
	updateSettings(settings);
}

// Updates

let update: UpdateState | undefined;

function watchUpdates(): void {
	let offered = false;
	watchUpdate((state) => {
		update = state;
		if (state && !offered) {
			offered = true;
			emit('updateavailable', undefined);
		}
	});
}

// Keys

/** Keys the embed didn't handle, ex. Space with `host` cursor control, so the host's own shortcuts work */
function forwardKeys(): void {
	addEventListener('keydown', (event) => {
		const target = event.target instanceof HTMLElement ? event.target : undefined;
		if (
			event.defaultPrevented ||
			['Shift', 'Control', 'Alt', 'Meta'].includes(event.key) ||
			target?.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
		) {
			return;
		}
		const { key, code, altKey, ctrlKey, metaKey, shiftKey } = event;
		emit('key', { key, code, altKey, ctrlKey, metaKey, shiftKey });
		// Keep the page from scrolling, the host handles the key
		if (key === ' ' || key.startsWith('Arrow')) {
			event.preventDefault();
		}
	});
}

// Commands

const handlers: { [Name in CommandName]: (input: z.output<(typeof commandSchemas)[Name]>) => unknown } = {
	options_update: (options) => applyOptions(options),
	dashboards_set: ({ dashboards }) => {
		setHostDashboards(dashboards);
		const shown = router && currentDashboard(router);
		if (!shown && dashboards[0]) {
			return router?.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: dashboards[0].id } });
		}
		return undefined;
	},
	dashboard_show: async ({ id }) => {
		if (!getDashboard(id)) {
			throw new AgentError(`There's no dashboard with the ID \`${id}\`.`);
		}
		await router?.navigate({ to: '/dashboards/$dashboardId', params: { dashboardId: id } });
	},
	source_create: (input) => createSource(input),
	source_update: ({ id, offset }) => {
		const source = requireSource(id);
		source.offset = offset ?? undefined;
		if (source.logId !== undefined) {
			if (offset === null) {
				lineUpLog(source.logId);
			} else {
				arrangeSources();
			}
		}
	},
	source_delete: ({ id }) => {
		const source = requireSource(id);
		hostSources.delete(id);
		hostOrder = hostOrder.filter((other) => other !== id);
		if (source.logId !== undefined) {
			closeLog(source.logId);
		}
	},
	source_order: ({ ids }) => {
		hostOrder = ids;
		arrangeSources();
	},
	timeline_update: (state) => {
		hostPlayback = { state, at: performance.now() };
		applyHostPlayback();
	},
	update_apply: async () => {
		if (!update) {
			throw new AgentError('No newer version of Studio is ready.');
		}
		await update.update.download();
		await update.update.restart();
	},
};

function isCommand(name: string): name is CommandName {
	return Object.hasOwn(commandSchemas, name);
}

async function runCommand({ command, input }: CommandMessage): Promise<unknown> {
	if (!isCommand(command)) {
		throw new AgentError(`There's no \`${String(command)}\` command.`);
	}
	const parsed = commandSchemas[command].safeParse(input ?? {});
	if (!parsed.success) {
		throw new AgentError(`Invalid input for \`${command}\`:\n${z.prettifyError(parsed.error)}`);
	}
	// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- The input was just validated with the command's schema
	const handler = handlers[command] as (input: unknown) => unknown;
	return (await handler(parsed.data)) ?? undefined;
}

function onCommand(event: MessageEvent<CommandMessage>): void {
	const message = event.data;
	if (message?.type !== 'command') {
		return;
	}
	void runCommand(message).then(
		(result) => {
			const reply: ReplyMessage = { type: 'reply', id: message.id, ok: true, result };
			port?.postMessage(reply);
			return undefined;
		},
		(error: unknown) => {
			const reply: ReplyMessage = {
				type: 'reply',
				id: message.id,
				ok: false,
				error: error instanceof Error ? error.message : String(error),
			};
			port?.postMessage(reply);
		},
	);
}

/** Wait for the page that framed this one to connect, then follow its commands. Call once the router is created. */
export function startEmbed(appRouter: RegisteredRouter): void {
	router = appRouter;
	if (import.meta.env.VITE_DOGLOG_IOS_RENDERER === '1') {
		const unsubscribe = appRouter.subscribe('onResolved', () => {
			unsubscribe();
			void import('./ios').then(({ startRenderer }) => startRenderer(handlers));
		});
		return;
	}
	addEventListener('message', (event: MessageEvent<{ tag?: unknown; type?: unknown; version?: unknown }>) => {
		const connection = event.ports[0];
		// Only the page that framed this one can connect, once
		if (
			port !== undefined ||
			event.source !== window.parent ||
			event.data?.tag !== messageTag ||
			event.data.type !== 'connect' ||
			connection === undefined
		) {
			return;
		}
		const version = event.data.version;
		if (version !== protocolVersion) {
			const refused: ConnectReply = {
				type: 'refused',
				version: protocolVersion,
				error: `This version of DogLog Studio needs version ${protocolVersion} of @team581/doglog-studio-embed, the host page uses version ${String(version)}.`,
			};
			// oxlint-disable-next-line unicorn/require-post-message-target-origin -- A `MessagePort`, which has no origin
			connection.postMessage(refused);
			return;
		}
		port = connection;
		port.addEventListener('message', onCommand);
		port.start();
		const connected: ConnectReply = { type: 'connected', version: protocolVersion };
		port.postMessage(connected);
	});

	watchPlayback();
	watchTimeRange();
	watchUpdates();
	forwardKeys();
	subscribeDashboards(() => {
		if (embedOptionsStore.get().dashboards === 'editable') {
			const dashboards = changedDashboards();
			if (dashboards) {
				emit('dashboards', dashboards);
			}
		}
	});
	let shown: string | undefined;
	appRouter.subscribe('onResolved', () => {
		const id = currentDashboard(appRouter)?.id;
		if (id !== undefined && id !== shown) {
			shown = id;
			emit('dashboard', { id });
		}
	});

	if (window.parent !== window) {
		// Once the first page loads, so the host's commands don't race it, ex. showing a dashboard
		const unsubscribe = appRouter.subscribe('onResolved', () => {
			unsubscribe();
			const ready: ReadyMessage = { tag: messageTag, type: 'ready' };
			// Says nothing about Studio's state, so any page that framed it may know it loaded
			window.parent.postMessage(ready, '*');
		});
	}
}
