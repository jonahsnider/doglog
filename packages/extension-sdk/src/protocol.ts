import type { SourceResourceRef } from './resources.ts';
export type Source = {
	/** Identifies the source in this window until it's closed. To save it, use `sourceRef`. */
	readonly id: string;
	readonly name: string;
	readonly type: 'live' | 'log';
	/** Use `sourceRef`, which also works in versions of Studio that don't send this. */
	readonly ref?: SourceResourceRef | undefined;
};
export type Entry = {
	readonly id: string;
	readonly name: string;
	readonly source: Source;
	readonly type: string;
	readonly kind: string;
	readonly metadata: Readonly<Record<string, unknown>>;
};
export type Option = string | number | boolean;
export type TimeRange = { readonly start: number; readonly end: number };
/**
 * A point or range on the timeline. Times are in seconds. Widgets and background workers measure from the start of the
 * displayed timeline. Processors measure from the start of their source.
 */
export type TimelineAnnotation = {
	/** Start in seconds. See `TimelineAnnotation` for the clock. */
	readonly start: number;
	/** End in seconds on the same clock as `start`. Omit it to mark a point. */
	readonly end?: number | undefined;
	readonly label: string;
	readonly description?: string | undefined;
	readonly color?: string | undefined;
};
export type FieldPoint = { readonly x: number; readonly y: number; readonly z?: number | undefined };
export type FieldShape = {
	readonly id?: string | undefined;
	readonly description?: string | undefined;
	readonly color?: string | undefined;
	readonly opacity?: number | undefined;
	/**
	 * Time to seek to on click, in seconds. Widgets and background workers measure from the start of the displayed
	 * timeline. Processors measure from the start of their source.
	 */
	readonly seekTime?: number | undefined;
} & (
	| { readonly type: 'point' | 'circle'; readonly center: FieldPoint; readonly radius?: number | undefined }
	| { readonly type: 'line' | 'arrow'; readonly from: FieldPoint; readonly to: FieldPoint }
	| { readonly type: 'path' | 'polygon'; readonly points: readonly FieldPoint[] }
	| { readonly type: 'text'; readonly position: FieldPoint; readonly text: string }
	| {
			readonly type: 'model';
			readonly position: FieldPoint;
			readonly path: string;
			readonly scale?: number | undefined;
			readonly yaw?: number | undefined;
			readonly pitch?: number | undefined;
			readonly roll?: number | undefined;
	  }
);
/** One of the extension's own pages, with an optional location within it. */
export type PageTarget = {
	/** Page ID from the manifest. */
	readonly page: string;
	/** Percent-encoded path within the page, starting with `/`. Defaults to `/`. */
	readonly path?: string | undefined;
	readonly query?: Readonly<Record<string, string>> | undefined;
};
export type PageLocation = {
	/** Page ID from the manifest. */
	readonly id: string;
	/** Percent-encoded path within the page, starting with `/`. */
	readonly path: string;
	readonly query: Readonly<Record<string, string>>;
};
/** Where Studio shows a widget. */
export type Placement = { readonly type: 'pane' } | ({ readonly type: 'page' } & PageLocation);
export type NotifyOptions = {
	/** A button that opens one of the extension's pages. */
	readonly action?: (PageTarget & { readonly label: string }) | undefined;
};
export type FieldOverlayClick = { readonly name: string; readonly id: string };
export type Timeline = {
	readonly time: number | undefined;
	readonly hover: number | undefined;
	readonly range: TimeRange | undefined;
	readonly visibleRange: TimeRange | undefined;
	readonly playback: 'paused' | 'playing' | 'following';
	readonly speed: number;
	readonly playbackRate: number;
	readonly live: boolean;
	/** Where each visible source starts on this timeline, in seconds by source ID. See `sourceTime`. */
	readonly sourceStarts?: Readonly<Record<string, number>> | undefined;
};
export type Theme = 'light' | 'dark';
export type Catalog = { sources: readonly Source[]; entries: readonly Entry[] };
export type Configuration = {
	bindings: Record<string, readonly string[]>;
	options: Record<string, Option>;
	state: string | undefined;
};
export type Columns<T> = { readonly timestamps: readonly number[]; readonly values: readonly T[] };
export type Frame = {
	type: 'frame';
	timeline: Timeline;
	catalog?: Catalog;
	config?: Configuration;
	variables?: ReadonlyMap<string, unknown>;
	appearance?: { theme: Theme; colors: Record<string, string> };
	values: Map<string, unknown>;
	histories: Map<string, Columns<unknown> & { reset: boolean }>;
};
export type BackgroundSnapshot = {
	readonly sources: readonly Source[];
	readonly liveConnected: boolean;
	readonly dashboardId: string | undefined;
	readonly playback: Timeline['playback'];
};
export type LifecycleEvents = {
	sourceOpened: Source;
	sourceClosed: Source;
	liveConnected: Source;
	liveDisconnected: Source;
	dashboardChanged: Pick<BackgroundSnapshot, 'dashboardId'>;
	playbackChanged: Pick<BackgroundSnapshot, 'playback'>;
};
export type Command =
	| ({ type: 'notify'; message: string } & NotifyOptions)
	| { type: 'openPage'; target: PageTarget & { replace?: boolean | undefined } }
	| { type: 'navigate'; target: Omit<PageTarget, 'page'> & { replace?: boolean | undefined } }
	| { type: 'variable'; name: string; json?: string | undefined; persist: boolean }
	| { type: 'fieldOverlay'; name: string; shapes: readonly FieldShape[] }
	| { type: 'annotations'; source: string; group: string; items: readonly TimelineAnnotation[] }
	| { type: 'watch'; id: string; channel: 'value' | 'samples'; active: boolean }
	| { type: 'seek'; time: number }
	| { type: 'hover'; time?: number | undefined }
	| { type: 'view'; range?: TimeRange | undefined }
	| { type: 'play' | 'pause' | 'follow' }
	| { type: 'speed'; speed: number }
	| { type: 'option'; id: string; value?: Option | undefined }
	| { type: 'state'; json: string };
