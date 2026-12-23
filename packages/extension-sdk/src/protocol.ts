export type Source = { readonly id: string; readonly name: string; readonly type: 'live' | 'log' };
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
export type Timeline = {
	readonly time: number | undefined;
	readonly hover: number | undefined;
	readonly range: TimeRange | undefined;
	readonly visibleRange: TimeRange | undefined;
	readonly playback: 'paused' | 'playing' | 'following';
	readonly speed: number;
	readonly playbackRate: number;
	readonly live: boolean;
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
	appearance?: { theme: Theme; colors: Record<string, string> };
	values: Map<string, unknown>;
	histories: Map<string, Columns<unknown> & { reset: boolean }>;
};
export type Command =
	| { type: 'watch'; id: string; channel: 'value' | 'samples'; active: boolean }
	| { type: 'seek'; time: number }
	| { type: 'hover'; time?: number | undefined }
	| { type: 'view'; range?: TimeRange | undefined }
	| { type: 'play' | 'pause' | 'follow' }
	| { type: 'speed'; speed: number }
	| { type: 'option'; id: string; value?: Option | undefined }
	| { type: 'state'; json: string };
