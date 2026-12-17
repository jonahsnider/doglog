// The messages between a host page and DogLog Studio's embed page, see the embedding spec in Studio

/** The protocol's major version, always the same as this package's major version */
export const protocolVersion = 1;

/** Marks messages on `window` as Studio embed messages, so other messages on the page are ignored */
export const messageTag = 'doglog-studio-embed';

export type EmbedOptions = {
	/** Show a single pane without dashboard spacing, a card frame or a pane header. Off by default. */
	frameless?: boolean;
	/** Whether Studio shows its timeline bar, `visible` by default */
	timelineBar?: 'visible' | 'hidden';
	/**
	 * `shared` (the default) lets the host and the user move the cursor, and Studio sends `playback` events. With `host`,
	 * Studio only follows the playback state the host sends.
	 */
	cursorControl?: 'shared' | 'host';
	/**
	 * `single` shows one dashboard without a switcher, `predefined` (the default) lets the user switch between the host's
	 * dashboards without changing them, and `editable` lets the user change them, sending `dashboards` events.
	 */
	dashboards?: 'single' | 'predefined' | 'editable';
	/** Whether Studio's sidebar shows the dashboards to switch between, off by default */
	dashboardSwitcher?: boolean;
	/** Whether Studio shows its entry browser, off by default */
	entryBrowser?: boolean;
	theme?: 'light' | 'dark' | 'system';
	themePreset?: 'doglog' | 'match13' | 'froglog' | 'hoglog' | 'neutral' | 'frc-colors' | 'custom';
	/** Hex color the `custom` theme preset is generated from, ex. `#1c1816` */
	themeColor?: string;
	/** The team whose colors the `frc-colors` theme preset uses */
	teamNumber?: number;
	highContrast?: boolean;
	visualizationPalette?: 'default' | 'protan' | 'deutan' | 'tritan';
	reduceMotion?: boolean;
	naturalScrolling?: boolean;
	/** Whether the timeline shows alerts */
	timelineAlerts?: boolean;
	/** Whether the timeline skips idle time */
	timelineCompress?: boolean;
	/** Whether the timeline shows active hub shifts */
	timelineShifts?: boolean;
};

/**
 * Where the cursor is, in seconds on the time base's own clock: its log's timestamps divided by 1,000,000. Sent on every
 * change and seek, and at least every 500 ms while playing.
 */
export type PlaybackState = {
	time: number;
	playing: boolean;
	/** How fast the cursor moves while playing, 1 is real time */
	rate: number;
};

/** A log for Studio to show, by bytes or by URL */
export type EmbedSource = {
	/** Chosen by the host, sources are matched by it when they change */
	id: string;
	/** The file's name with its extension, ex. `qual12.wpilog`, needed with `data` */
	name?: string;
	/** HTTP(S) URL of a WPILOG, `.wpilogxz`, HOOT, or REVLOG file */
	url?: string;
	/** The file's contents, instead of `url` */
	data?: Blob | ArrayBuffer;
	/** Seconds after the time base this source starts, lined up automatically when left out */
	offset?: number;
};

/** A dashboard's layout, in the same form as Studio's agent commands take */
export type EmbedLayout =
	| { kind: 'pane'; widget?: EmbedWidget; size?: number }
	| { kind: 'split'; direction: 'row' | 'column'; size?: number; children: EmbedLayout[] };

export type EmbedWidget = {
	type: string;
	options?: Record<string, string>;
	bindings?: {
		entry: string;
		role?: string;
		color?: number;
		hidden?: boolean;
		robot?: string;
		connectedFrom?: number[];
	}[];
};

export type EmbedDashboard = {
	/** Chosen by the host, or by Studio for dashboards users add in `editable` mode */
	id: string;
	/** Left out, Studio suggests one from its entries */
	name?: string;
	/** Keeps users from changing the dashboard until they unlock it, in `editable` mode */
	locked?: boolean;
	layout?: EmbedLayout;
};

export type SourceStatus =
	| { id: string; status: 'loading'; progress?: number }
	| { id: string; status: 'loaded' }
	| { id: string; status: 'error'; error: string };

/** What each event sends the host */
export type EmbedEvents = {
	/** The cursor moved or playback changed, only with `shared` cursor control */
	playback: PlaybackState;
	/** The time base's range changed, in seconds on its own clock. `null` without data. */
	timerange: { start: number; end: number } | null;
	source: SourceStatus;
	/** The user changed dashboards, only in `editable` mode */
	dashboards: EmbedDashboard[];
	/** Another dashboard is shown */
	dashboard: { id: string };
	/** A key the embed didn't handle, while it had focus */
	key: { key: string; code: string; altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean };
	/** A newer version of Studio is ready, switch to it with `applyUpdate()` */
	updateavailable: undefined;
	/** The embed reloaded and got the host's state again */
	reconnect: undefined;
	/** The embed couldn't connect, ex. because of a protocol version mismatch */
	error: { message: string };
};

/** What each command takes */
export type EmbedCommands = {
	options_update: EmbedOptions;
	dashboards_set: { dashboards: EmbedDashboard[] };
	dashboard_show: { id: string };
	source_create: EmbedSource;
	source_update: { id: string; offset: number | null };
	source_delete: { id: string };
	source_order: { ids: string[] };
	timeline_update: PlaybackState;
	update_apply: Record<string, never>;
};

/** Sent by the embed to the window that framed it once it loads, and again after every reload */
export type ReadyMessage = { tag: typeof messageTag; type: 'ready' };
/** Sent by the host to the embed's window with a `MessagePort` that carries every other message */
export type ConnectMessage = { tag: typeof messageTag; type: 'connect'; version: number };

/** On the port */
export type ConnectReply = { type: 'connected'; version: number } | { type: 'refused'; version: number; error: string };
export type CommandMessage = { type: 'command'; id: number; command: keyof EmbedCommands; input: unknown };
export type ReplyMessage =
	| { type: 'reply'; id: number; ok: true; result?: unknown }
	| {
			type: 'reply';
			id: number;
			ok: false;
			error: string;
	  };
export type EventMessage = { type: 'event'; event: keyof EmbedEvents; data: unknown };

/**
 * The cursor's time `now` milliseconds (on `performance.now()`'s clock) after `at`, when `playback` was sent or
 * received. Studio moves its cursor with the same calculation between messages.
 */
export function timeAt(playback: PlaybackState, at: number, now: number): number {
	return playback.playing ? playback.time + ((now - at) / 1000) * playback.rate : playback.time;
}
