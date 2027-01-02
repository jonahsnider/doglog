import { resolveResource, type ResolveResource, type ResourceRequest, type StudioResources } from './resources.ts';
import type { ExtensionStorage, StorageRequest, Json } from './storage.ts';
import type { RobotInfo, RobotModel, RobotModelRequest } from './robots.ts';
import type { Dashboard, DashboardRequest } from './dashboard.ts';
import {
	createCommands,
	createIntents,
	type CommandsReply,
	type CommandsRequest,
	type SimulatorTarget,
} from './intents.ts';
import Emittery from 'emittery';
import { createAtom } from '@tanstack/store';
import { append, type Samples } from './history.ts';
import type {
	LifecycleEvents,
	FieldClick,
	FieldEvent,
	FieldOverlayDrag,
	FieldOverlayClick,
	Catalog,
	Command,
	Configuration,
	Entry,
	Frame,
	PageLocation,
	Placement,
	Theme,
	Timeline,
} from './protocol.ts';

type Snapshot = {
	catalog: Catalog;
	byId: ReadonlyMap<string, Entry>;
	bySource: ReadonlyMap<string, ReadonlyMap<string, Entry>>;
	timeline: Timeline;
	theme: Theme;
	config: Configuration;
	placement: Placement | undefined;
	state: unknown;
	variables: ReadonlyMap<string, unknown>;
	values: ReadonlyMap<string, unknown>;
	histories: ReadonlyMap<string, Samples<unknown>>;
};

const initial: Snapshot = {
	catalog: { entries: [], sources: [] },
	byId: new Map(),
	bySource: new Map(),
	timeline: {
		time: undefined,
		hover: undefined,
		range: undefined,
		visibleRange: undefined,
		playback: 'paused',
		speed: 1,
		playbackRate: 1,
		live: false,
	},
	theme: 'light',
	config: { bindings: {}, options: {}, state: undefined },
	placement: undefined,
	state: undefined,
	variables: new Map(),
	values: new Map(),
	histories: new Map(),
};

export const snapshot = createAtom(initial);

function decode(json: string | undefined): unknown {
	if (!json) return undefined;
	try {
		return immutable(JSON.parse(json));
	} catch {
		return undefined;
	}
}

// Messages are private structured clones. Freeze them once before sharing them
// between readers. Typed array views cannot be frozen.
function immutable<T>(value: T): T {
	if (!value || typeof value !== 'object' || ArrayBuffer.isView(value) || Object.isFrozen(value)) return value;
	Object.freeze(value);
	if (Array.isArray(value)) {
		for (const item of value) immutable(item);
	} else {
		for (const item of Object.values(value)) immutable(item);
	}
	return value;
}

function indexEntries(catalog: Catalog) {
	const sources = new Map(catalog.sources.map((source) => [source.id, new Map<string, Entry>()]));
	for (const entry of catalog.entries) sources.get(entry.source.id)?.set(entry.name, entry);
	return sources;
}

// Timeline-only frames can reuse both maps. A final unsubscribe must still evict
// stale data even if the next frame carries no changes for that channel.
const prune = { value: false, samples: false };
function applyUpdates<T, U>(
	channel: keyof typeof watches,
	old: ReadonlyMap<string, T>,
	updates: ReadonlyMap<string, U>,
	byId: Snapshot['byId'],
	catalogChanged: boolean,
	apply: (update: U, previous: T | undefined) => T,
): ReadonlyMap<string, T> {
	if (!updates.size && !catalogChanged && !prune[channel]) return old;
	const next = new Map(old);
	const watched = watches[channel];
	if (catalogChanged || prune[channel]) {
		for (const id of old.keys()) if (!byId.has(id) || !watched.has(id)) next.delete(id);
		prune[channel] = false;
	}
	for (const [id, update] of updates) {
		if (byId.has(id) && watched.has(id)) next.set(id, apply(update, old.get(id)));
	}
	return next;
}

export function receive(frame: Frame) {
	const old = snapshot.get();
	const byId = frame.catalog ? new Map(frame.catalog.entries.map((entry) => [entry.id, entry])) : old.byId;
	const histories = applyUpdates('samples', old.histories, frame.histories, byId, !!frame.catalog, (delta, previous) =>
		append(delta.reset ? undefined : previous, { timestamps: delta.timestamps, values: immutable(delta.values) }),
	);
	const values = applyUpdates('value', old.values, frame.values, byId, !!frame.catalog, immutable);
	const config = frame.config ?? old.config;
	snapshot.set({
		variables: frame.variables
			? new Map([...frame.variables].map(([name, value]) => [name, immutable(value)]))
			: old.variables,
		catalog: immutable(frame.catalog) ?? old.catalog,
		byId,
		bySource: frame.catalog ? indexEntries(frame.catalog) : old.bySource,
		config,
		placement: old.placement,
		theme: frame.appearance?.theme ?? old.theme,
		timeline: immutable(frame.timeline),
		values,
		histories,
		state: config.state === old.config.state ? old.state : decode(config.state),
	});
}

function place(placement: Placement) {
	const old = snapshot.get();
	snapshot.set({ ...old, placement: immutable(placement) });
	if (old.placement && placement.type === 'page') {
		const { id, path, query } = placement;
		void events.emit('pageChanged', { id, path, query });
	}
}

const pendingOverlays = new Map<string, Extract<Command, { type: 'fieldOverlay' }>>();
const pendingRequests = new Set<(connection: MessagePort) => void>();
let port: MessagePort | undefined;
function requestStudio<T extends object>(
	type: 'dashboard' | 'storage' | 'commands' | 'resource' | 'robotModel',
	request: DashboardRequest | StorageRequest | CommandsRequest | ResourceRequest | RobotModelRequest,
): Promise<T> {
	return new Promise((resolve, reject) => {
		const { port1, port2 } = new MessageChannel();
		function post(connection: MessagePort) {
			try {
				connection.postMessage({ type, request, reply: port2 }, [port2]);
			} catch (error) {
				clearTimeout(timeout);
				port1.close();
				port2.close();
				reject(error instanceof Error ? error : new Error(String(error)));
			}
		}
		// Commands have their own time limit, and an export can wait for the user to choose where to save
		const timeout =
			type === 'commands'
				? undefined
				: setTimeout(() => {
						pendingRequests.delete(post);
						port1.close();
						reject(new Error(`Studio did not respond to the ${type} request.`));
					}, 30000);
		port1.onmessage = ({ data }: MessageEvent<T | Extract<CommandsReply, { error: string }> | { opening: true }>) => {
			clearTimeout(timeout);
			if ('opening' in data) return;
			port1.close();
			if ('error' in data) {
				const { error, commands } = data;
				reject(Object.assign(new Error(error), commands && { name: 'AmbiguousIntentError', commands }));
			} else resolve(data);
		};
		if (port) post(port);
		else pendingRequests.add(post);
	});
}
export async function dashboard(request: DashboardRequest): Promise<Dashboard> {
	return (await requestStudio<{ dashboard: Dashboard }>('dashboard', request)).dashboard;
}
const sendCommands = async (request: CommandsRequest) =>
	(await requestStudio<{ value: unknown }>('commands', request)).value;
export async function startSimulator(): Promise<void> {
	await sendCommands({ action: 'startSimulator' });
}
export async function watchSimulator(target: SimulatorTarget = {}): Promise<void> {
	await sendCommands({ action: 'watchSimulator', target });
}
export const commands = createCommands(sendCommands);
export const intents = createIntents(sendCommands);
const sendResource = async (request: ResourceRequest) =>
	(await requestStudio<{ value: string | undefined }>('resource', request)).value;
export const resources: StudioResources & {
	/** The visible source or entry a reference is to, `undefined` if it isn't open. Never opens anything. */
	resolve: ResolveResource;
} = {
	async open(ref, options) {
		await sendResource({ action: 'open', ref, ...options });
	},
	link: async (ref, options) => (await sendResource({ action: 'link', ref, ...options }))!,
	shareLink: (ref, options) => sendResource({ action: 'share', ref, ...options }),
	resolve: ((ref) => resolveResource(snapshot.get().catalog, ref)) as ResolveResource,
};
export const storage: ExtensionStorage = {
	async get(key) {
		return (await requestStudio<{ value: Json | undefined }>('storage', { action: 'get', key })).value;
	},
	async set(key, value) {
		await requestStudio('storage', { action: 'set', key, value });
	},
	async delete(key) {
		await requestStudio('storage', { action: 'delete', key });
	},
};
const receivedRobots = createAtom<readonly RobotInfo[] | undefined>(undefined);
let robotsWatched = false;
/** The robots in Studio, which only reads and sends them once something here does */
export const robots = createAtom(() => {
	if (!robotsWatched) {
		robotsWatched = true;
		port?.postMessage({ type: 'robots' });
	}
	return receivedRobots.get();
});
export async function loadRobotModel(robot: string, part?: string): Promise<RobotModel> {
	return (await requestStudio<{ model: RobotModel }>('robotModel', { robot, part })).model;
}
/** A port to load Studio's own widgets over, see `renderer.ts` */
export function openRendererPort(): MessagePort {
	const { port1, port2 } = new MessageChannel();
	const post = (connection: MessagePort) => connection.postMessage({ type: 'renderer', port: port2 }, [port2]);
	if (port) post(port);
	else pendingRequests.add(post);
	return port1;
}
export function send(command: Command) {
	if (!port && command.type === 'fieldOverlay') pendingOverlays.set(command.name, command);
	port?.postMessage(command);
}

const watches = { value: new Map<string, number>(), samples: new Map<string, number>() };

export function watch(channel: keyof typeof watches, id: string | undefined) {
	if (id === undefined) return;
	const counts = watches[channel];
	const before = counts.get(id) ?? 0;
	counts.set(id, before + 1);
	if (!before) send({ type: 'watch', id, channel, active: true });
	return () => {
		const count = counts.get(id)!;
		if (count > 1) counts.set(id, count - 1);
		else {
			counts.delete(id);
			prune[channel] = true;
			send({ type: 'watch', id, channel, active: false });
		}
	};
}

type Diagnostic = { type: 'diagnostic'; level: 'warn' | 'error' | 'fatal'; message: string };
function describe(value: unknown) {
	if (value instanceof Error) return value.stack ?? value.message;
	if (typeof value === 'string') return value;
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return Object.prototype.toString.call(value);
	}
}

export type StudioEvents = Emittery<
	LifecycleEvents & {
		fieldClick: FieldClick;
		fieldOverlayDrag: FieldOverlayDrag;
		fieldOverlayClick: FieldOverlayClick;
		pageChanged: PageLocation;
	}
>;
export const events: StudioEvents = new Emittery();

export function initialize() {
	const pending: Diagnostic[] = [];
	function report(level: Diagnostic['level'], ...args: unknown[]) {
		const diagnostic: Diagnostic = { type: 'diagnostic', level, message: args.map(describe).join(' ') };
		if (port) port.postMessage(diagnostic);
		else if (pending.length < 100) pending.push(diagnostic);
	}
	for (const level of ['warn', 'error'] as const) {
		const original = console[level];
		console[level] = (...args: unknown[]) => {
			original.apply(console, args);
			report(level, ...args);
		};
	}
	window.addEventListener('error', (event) => report('fatal', event.error ?? event.message));
	window.addEventListener('unhandledrejection', (event) => report('fatal', event.reason));
	window.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
		if (event.source !== window.parent || event.data?.type !== 'doglog:connect' || !event.ports[0]) return;
		connect(event.ports[0], pending.splice(0));
	});
}
export function connect(connection: MessagePort, pending: Diagnostic[] = []) {
	port?.close();
	port = connection;
	port.onmessage = ({
		data,
	}: MessageEvent<
		Frame | FieldEvent | { type: 'placement'; placement: Placement } | { type: 'robots'; robots: readonly RobotInfo[] }
	>) => {
		if (data.type === 'placement') {
			place(data.placement);
			return;
		}
		if (data.type === 'robots') {
			receivedRobots.set(immutable(data.robots));
			return;
		}
		if (data.type === 'fieldClick') {
			void events.emit('fieldClick', data.click);
			return;
		}
		if (data.type === 'fieldOverlayDrag') {
			void events.emit('fieldOverlayDrag', data.drag);
			return;
		}
		if (data.type === 'fieldOverlayClick') {
			void events.emit('fieldOverlayClick', data.click);
			return;
		}
		if (data.type !== 'frame') return;
		if (typeof document !== 'undefined' && data.appearance) {
			const { style } = document.documentElement;
			style.colorScheme = data.appearance.theme;
			for (const [name, color] of Object.entries(data.appearance.colors)) style.setProperty(name, color);
		}
		receive(data);
	};
	port.postMessage({ type: 'ready', protocol: 1 });
	for (const diagnostic of pending) port.postMessage(diagnostic);
	if (robotsWatched) port.postMessage({ type: 'robots' });

	for (const overlay of pendingOverlays.values()) send(overlay);
	pendingOverlays.clear();
	for (const post of pendingRequests) post(port);
	pendingRequests.clear();
	for (const channel of ['value', 'samples'] as const) {
		for (const id of watches[channel].keys()) send({ type: 'watch', id, channel, active: true });
	}
}
