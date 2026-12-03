import {
	type CommandMessage,
	type ConnectMessage,
	type ConnectReply,
	type EmbedCommands,
	type EmbedDashboard,
	type EmbedEvents,
	type EmbedOptions,
	type EmbedSource,
	type EventMessage,
	messageTag,
	type PlaybackState,
	protocolVersion,
	type ReplyMessage,
} from './protocol.ts';

export {
	messageTag,
	protocolVersion,
	timeAt,
	type CommandMessage,
	type ConnectMessage,
	type ConnectReply,
	type EmbedCommands,
	type EventMessage,
	type ReadyMessage,
	type ReplyMessage,
	type EmbedDashboard,
	type EmbedEvents,
	type EmbedLayout,
	type EmbedOptions,
	type EmbedSource,
	type EmbedWidget,
	type PlaybackState,
	type SourceStatus,
} from './protocol.ts';

export type MountOptions = {
	/** The embed page, `https://doglog.studio/embed/` by default */
	url?: string;
	options?: EmbedOptions;
	dashboards?: EmbedDashboard[];
	/** The dashboard to show first, the first one by default */
	shownDashboard?: string;
	sources?: EmbedSource[];
	playback?: PlaybackState;
	/** Whether the browser's agent can use the embed's agent commands, off by default */
	agents?: boolean;
};

export type StudioEmbed = {
	readonly iframe: HTMLIFrameElement;
	/** Resolves once the embed first connects, rejects if it refuses to, ex. because of a version mismatch */
	readonly ready: Promise<void>;
	/** Replace every option, options left out use their defaults */
	setOptions(options: EmbedOptions): Promise<void>;
	/** Replace the dashboards, passing the ones the embed sent in a `dashboards` event changes nothing */
	setDashboards(dashboards: EmbedDashboard[]): Promise<void>;
	showDashboard(id: string): Promise<void>;
	/** Set the sources in order, the first is the time base. Only sources that changed are opened again. */
	setSources(sources: EmbedSource[]): Promise<void>;
	setPlayback(playback: PlaybackState): Promise<void>;
	/** Reload the embed into a newer version of Studio, after an `updateavailable` event */
	applyUpdate(): Promise<void>;
	on<Event extends keyof EmbedEvents>(event: Event, listener: (data: EmbedEvents[Event]) => void): () => void;
	/** Remove the iframe and stop listening */
	destroy(): void;
};

type Listener = (data: unknown) => void;

function sameSource(a: EmbedSource, b: EmbedSource): boolean {
	return a.url === b.url && a.data === b.data && a.name === b.name;
}

function samePlayback(a: PlaybackState | undefined, b: PlaybackState): boolean {
	return a !== undefined && a.time === b.time && a.playing === b.playing && a.rate === b.rate;
}

/** Show DogLog Studio in an iframe added to `container` */
export function mountStudio(container: HTMLElement, init: MountOptions = {}): StudioEmbed {
	const url = new URL(init.url ?? 'https://doglog.studio/embed/', location.href);
	const iframe = document.createElement('iframe');
	iframe.src = url.href;
	iframe.title = 'DogLog Studio';
	iframe.allow = ['fullscreen', 'clipboard-write', 'autoplay', 'encrypted-media', 'picture-in-picture']
		.concat(init.agents === true ? ['tools'] : [])
		.join('; ');
	iframe.style.border = '0';
	iframe.style.width = '100%';
	iframe.style.height = '100%';
	iframe.style.display = 'block';

	// The host's latest state, sent again when the embed reloads
	let options = init.options ?? {};
	let dashboards = init.dashboards;
	let shown = init.shownDashboard;
	let sources = new Map((init.sources ?? []).map((source) => [source.id, source]));
	let playback = init.playback;

	const listeners = new Map<string, Set<Listener>>();
	const emit = (event: string, data: unknown) => {
		for (const listener of listeners.get(event) ?? []) {
			listener(data);
		}
	};

	let port: MessagePort | undefined;
	let connections = 0;
	let nextId = 0;
	const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
	let waiting: (() => void)[] = [];
	let resolveReady!: () => void;
	let rejectReady!: (error: Error) => void;
	const ready = new Promise<void>((resolve, reject) => {
		resolveReady = resolve;
		rejectReady = reject;
	});
	// Hosts that don't wait for `ready` shouldn't see an unhandled rejection
	ready.catch(() => {});

	const post = (connected: MessagePort, command: keyof EmbedCommands, input: unknown): Promise<unknown> => {
		const id = nextId++;
		const message: CommandMessage = { type: 'command', id, command, input };
		connected.postMessage(message);
		return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
	};

	/** Send a command once connected, resolving with its result */
	const send = async (command: keyof EmbedCommands, input: unknown): Promise<unknown> => {
		while (port === undefined) {
			// oxlint-disable-next-line no-await-in-loop -- Waits to connect, then sends once
			await new Promise<void>((resolve) => waiting.push(resolve));
		}
		return post(port, command, input);
	};

	const createSource = (source: EmbedSource) => send('source_create', source);

	/** Send all the host's state to a newly connected embed */
	const replay = (connected: MessagePort) => {
		const sends = [post(connected, 'options_update', options)];
		if (dashboards !== undefined) {
			sends.push(post(connected, 'dashboards_set', { dashboards }));
		}
		if (shown !== undefined) {
			sends.push(post(connected, 'dashboard_show', { id: shown }));
		}
		for (const source of sources.values()) {
			sends.push(post(connected, 'source_create', source));
		}
		sends.push(post(connected, 'source_order', { ids: [...sources.keys()] }));
		if (playback !== undefined) {
			sends.push(post(connected, 'timeline_update', playback));
		}
		// Failures are sent as events too, ex. a source that can't be read
		for (const sent of sends) {
			sent.catch(() => {});
		}
	};

	const onPortMessage = (event: MessageEvent<ReplyMessage | EventMessage>) => {
		const message = event.data;
		if (message.type === 'reply') {
			const request = pending.get(message.id);
			pending.delete(message.id);
			if (message.ok) {
				request?.resolve(message.result);
			} else {
				request?.reject(new Error(message.error));
			}
			return;
		}
		// Keep what the embed changed, so it's sent back after a reload
		if (message.event === 'playback') {
			playback = message.data as PlaybackState;
		} else if (message.event === 'dashboards') {
			dashboards = message.data as EmbedDashboard[];
		} else if (message.event === 'dashboard') {
			shown = (message.data as { id: string }).id;
		}
		emit(message.event, message.data);
	};

	const onWindowMessage = (event: MessageEvent) => {
		const data = event.data as { tag?: unknown; type?: unknown } | null;
		if (
			event.source !== iframe.contentWindow ||
			event.origin !== url.origin ||
			data?.tag !== messageTag ||
			data.type !== 'ready'
		) {
			return;
		}
		// The embed's page loaded or reloaded, replies to the old page's commands won't come
		port?.close();
		port = undefined;
		for (const request of pending.values()) {
			request.reject(new Error('DogLog Studio reloaded before replying'));
		}
		pending.clear();

		const channel = new MessageChannel();
		const connecting = channel.port1;
		connecting.onmessage = (reply: MessageEvent<ConnectReply>) => {
			if (reply.data.type === 'refused') {
				emit('error', { message: reply.data.error });
				rejectReady(new Error(reply.data.error));
				return;
			}
			connecting.onmessage = onPortMessage;
			port = connecting;
			replay(connecting);
			connections++;
			if (connections === 1) {
				resolveReady();
			} else {
				emit('reconnect', undefined);
			}
			const resume = waiting;
			waiting = [];
			for (const resolve of resume) {
				resolve();
			}
		};
		const connect: ConnectMessage = { tag: messageTag, type: 'connect', version: protocolVersion };
		iframe.contentWindow?.postMessage(connect, url.origin, [channel.port2]);
	};

	addEventListener('message', onWindowMessage);
	container.append(iframe);

	return {
		iframe,
		ready,
		async setOptions(next) {
			options = next;
			await send('options_update', next);
		},
		async setDashboards(next) {
			dashboards = next;
			await send('dashboards_set', { dashboards: next });
		},
		async showDashboard(id) {
			shown = id;
			await send('dashboard_show', { id });
		},
		async setSources(next) {
			const previous = sources;
			sources = new Map(next.map((source) => [source.id, source]));
			const sends: Promise<unknown>[] = [];
			for (const [id, source] of previous) {
				const replacement = sources.get(id);
				if (replacement === undefined || !sameSource(source, replacement)) {
					sends.push(send('source_delete', { id }));
				}
			}
			for (const source of next) {
				const before = previous.get(source.id);
				if (before === undefined || !sameSource(before, source)) {
					sends.push(createSource(source));
				} else if (before.offset !== source.offset) {
					sends.push(send('source_update', { id: source.id, offset: source.offset ?? null }));
				}
			}
			const order = [...sources.keys()];
			if (order.join('\n') !== [...previous.keys()].join('\n') || sends.length > 0) {
				sends.push(send('source_order', { ids: order }));
			}
			await Promise.all(sends);
		},
		async setPlayback(next) {
			if (samePlayback(playback, next)) {
				return;
			}
			playback = next;
			await send('timeline_update', next);
		},
		async applyUpdate() {
			await send('update_apply', {});
		},
		on(event, listener) {
			let set = listeners.get(event);
			if (set === undefined) {
				set = new Set();
				listeners.set(event, set);
			}
			const added = listener as Listener;
			set.add(added);
			return () => set.delete(added);
		},
		destroy() {
			removeEventListener('message', onWindowMessage);
			port?.close();
			port = undefined;
			iframe.remove();
		},
	};
}
