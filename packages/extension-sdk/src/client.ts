import { createAtom } from '@tanstack/store';
import { append, type Samples } from './history.ts';
import type { Catalog, Command, Configuration, Entry, Frame, Theme, Timeline } from './protocol.ts';

type Snapshot = {
	catalog: Catalog;
	byId: ReadonlyMap<string, Entry>;
	bySource: ReadonlyMap<string, ReadonlyMap<string, Entry>>;
	timeline: Timeline;
	theme: Theme;
	config: Configuration;
	state: unknown;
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
	state: undefined,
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

export function receive(frame: Frame) {
	const old = snapshot.get();
	const histories = new Map(old.histories);
	for (const [id, delta] of frame.histories) {
		immutable(delta.values);
		histories.set(
			id,
			append(delta.reset ? undefined : histories.get(id), { timestamps: delta.timestamps, values: delta.values }),
		);
	}
	const values = new Map(old.values);
	for (const [id, value] of frame.values) values.set(id, immutable(value));
	const byId = frame.catalog ? new Map(frame.catalog.entries.map((entry) => [entry.id, entry])) : old.byId;
	for (const id of histories.keys()) if (!byId.has(id) || !watches.samples.has(id)) histories.delete(id);
	for (const id of values.keys()) if (!byId.has(id) || !watches.value.has(id)) values.delete(id);
	const config = frame.config ?? old.config;
	snapshot.set({
		catalog: immutable(frame.catalog) ?? old.catalog,
		byId,
		bySource: frame.catalog ? indexEntries(frame.catalog) : old.bySource,
		config,
		theme: frame.appearance?.theme ?? old.theme,
		timeline: immutable(frame.timeline),
		values,
		histories,
		state: config.state === old.config.state ? old.state : decode(config.state),
	});
}

let port: MessagePort | undefined;
export function send(command: Command) {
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
		port?.close();
		port = event.ports[0];
		port.onmessage = ({ data }: MessageEvent<Frame>) => {
			if (data.type !== 'frame') return;
			if (data.appearance) {
				const { style } = document.documentElement;
				style.colorScheme = data.appearance.theme;
				for (const [name, color] of Object.entries(data.appearance.colors)) style.setProperty(name, color);
			}
			receive(data);
		};
		port.postMessage({ type: 'ready', protocol: 1 });
		for (const diagnostic of pending.splice(0)) port.postMessage(diagnostic);
		for (const channel of ['value', 'samples'] as const) {
			for (const id of watches[channel].keys()) send({ type: 'watch', id, channel, active: true });
		}
	});
}
