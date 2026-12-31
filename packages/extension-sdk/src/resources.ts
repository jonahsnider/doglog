import type { Catalog, Entry, Source, Timeline } from './protocol.ts';

/**
 * An open log or live session. References are plain JSON, so they can be saved in widget state or extension storage.
 *
 * A `recording` is identified by its contents, so it still resolves after its file is moved or renamed, and in other
 * windows and on other devices. A `session` only resolves in the window it came from, until that source is closed.
 */
export type SourceResourceRef =
	| {
			readonly type: 'source';
			readonly kind: 'recording';
			readonly id: string;
			/** File name when the reference was made, for messages. It isn't part of the recording's identity. */
			readonly name?: string | undefined;
			/** Where the team's storage has it, so teammates can open it without the file */
			readonly cloud?: { readonly run: string; readonly file: string } | undefined;
	  }
	| { readonly type: 'source'; readonly kind: 'session'; readonly id: string };
/** An entry of one source. To show an entry from whichever log is open, bind it by name instead. */
export type EntryResourceRef = {
	readonly type: 'entry';
	readonly source: SourceResourceRef;
	readonly name: string;
};
export type DashboardResourceRef = { readonly type: 'dashboard'; readonly id: string };
export type PaneResourceRef = { readonly type: 'pane'; readonly dashboardId: string; readonly id: string };
/** A location in an extension's page */
export type PageResourceRef = {
	readonly type: 'page';
	/** Extension ID from its manifest */
	readonly extension: string;
	/** Page ID from its manifest */
	readonly page: string;
	/** Percent-encoded path within the page, starting with `/`. Defaults to `/`. */
	readonly path?: string | undefined;
	readonly query?: Readonly<Record<string, string>> | undefined;
};
export type ResourceRef =
	| SourceResourceRef
	| EntryResourceRef
	| DashboardResourceRef
	| PaneResourceRef
	| PageResourceRef;

export type ResourceOptions = {
	/** Moment to go to, in seconds from the start of the source. Only for sources and entries. See `sourceTime`. */
	readonly time?: number | undefined;
};
export type ResourceRequest = { action: 'open' | 'link' | 'share'; ref: ResourceRef } & ResourceOptions;
/** `opening` comes first when opening, since loading a log can take minutes */
export type ResourceReply = { opening: true } | { value: string | undefined } | { error: string };

export interface ResolveResource {
	(ref: SourceResourceRef): Source | undefined;
	(ref: EntryResourceRef): Entry | undefined;
	(ref: SourceResourceRef | EntryResourceRef): Source | Entry | undefined;
}
export interface StudioResources {
	/**
	 * Shows a resource, opening its log first if it's closed. Resolves once it's shown. Rejects if it's missing, or if the
	 * user has to choose the log's file again.
	 */
	open(ref: ResourceRef, options?: ResourceOptions): Promise<void>;
	/** A link that opens the resource in Studio on this device. Rejects for sessions, which a link can't open. */
	link(ref: ResourceRef, options?: ResourceOptions): Promise<string>;
	/** A link that teammates can open, or `undefined` if the resource isn't in Cloud */
	shareLink(ref: ResourceRef, options?: ResourceOptions): Promise<string | undefined>;
}

/** A reference to a source. A log's is a `session` until Studio has read the whole file. */
export function sourceRef(source: Source): SourceResourceRef {
	return source.ref ?? { type: 'source', kind: 'session', id: source.id };
}
export function entryRef(entry: Entry): EntryResourceRef {
	return { type: 'entry', source: sourceRef(entry.source), name: entry.name };
}

function matches(source: Source, ref: SourceResourceRef) {
	const { ref: own } = source;
	if (ref.kind === 'recording') return own?.kind === 'recording' && own.id === ref.id;
	// Every live session has the same source ID. A log's still finds it after it's identified.
	return (own?.kind === 'session' ? own.id : source.id) === ref.id;
}

/** The visible source or entry a reference is to, `undefined` if it isn't open. Never opens anything. */
export function resolveResource(catalog: Catalog, ref: SourceResourceRef): Source | undefined;
export function resolveResource(catalog: Catalog, ref: EntryResourceRef): Entry | undefined;
export function resolveResource(
	catalog: Catalog,
	ref: SourceResourceRef | EntryResourceRef,
): Source | Entry | undefined;
export function resolveResource(catalog: Catalog, ref: SourceResourceRef | EntryResourceRef) {
	const source = catalog.sources.find((item) => matches(item, ref.type === 'entry' ? ref.source : ref));
	if (ref.type === 'source' || !source) return source;
	return catalog.entries.find((entry) => entry.source.id === source.id && entry.name === ref.name);
}

/** Converts a time on the displayed timeline, like the cursor's, to seconds from the start of a source */
export function sourceTime(timeline: Timeline, source: Source, time: number): number | undefined {
	const start = timeline.sourceStarts?.[source.id];
	return start === undefined ? undefined : time - start;
}
