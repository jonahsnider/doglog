// Messages between Studio and the widgets it draws inside an extension's frame, see the extension-ui spec. Everything
// here is data. The frame runs Studio's widget code, and Studio never runs the extension's.
import type { StructDeclaration } from 'wpilib-struct';
import type { FieldKey } from '@/data/field-entry';
import type { SamplesTransfer } from '@/data/samples';
import type { TimeRange } from '@/data/data-store';
import type { Source } from '@/data/source-store';
import type { Settings } from '@/settings';
import type { Timeline } from '@/timeline/timeline';
import type { ContributedFields } from '../fields';
import type { RendererManifest } from './manifest';

export const rendererDownloadError = "Studio's widgets couldn't be downloaded. Check your internet connection.";

/** The settings that change how widgets look */
export type RendererSettings = Pick<
	Settings,
	| 'themePreset'
	| 'themeColor'
	| 'frcColors'
	| 'highContrast'
	| 'visualizationPalette'
	| 'reduceMotion'
	| 'units'
	| 'naturalScrolling'
> & { readonly theme: 'light' | 'dark' };

/** An entry without its samples, which are only sent once a widget reads them */
export type MirroredEntry = {
	readonly name: string;
	readonly type: string;
	readonly metadata: Readonly<Record<string, unknown>>;
	/** For a field of a struct, array, or protobuf entry, which reads the samples of the entry it's in */
	readonly field?: { readonly root: string; readonly path: readonly FieldKey[]; readonly unit: string | undefined };
};

export type MirroredSource = {
	readonly id: string;
	readonly type: 'log' | 'live';
	/** File name of a log */
	readonly name: string;
	readonly status: Source['status'];
	/** Whether a live source hasn't sent its first sample */
	readonly waitingForData: boolean;
	readonly entries: readonly MirroredEntry[];
	readonly schemas: ReadonlyMap<string, readonly StructDeclaration[]>;
};

export type MirroredTimes = {
	readonly source: string;
	readonly range: TimeRange | undefined;
	readonly gaps: readonly TimeRange[];
	readonly disconnectedAt: number | undefined;
};

export type MirroredTimeline = Pick<Timeline, 'time' | 'playback' | 'speed' | 'playbackRate' | 'live'>;

export type HistoryUpdate = { readonly source: string; readonly name: string } & (
	| { readonly reset: SamplesTransfer }
	| { readonly timestamps: readonly number[]; readonly values: readonly unknown[] }
);

/** What changed in Studio since the last update */
export type RendererUpdate = {
	readonly type: 'update';
	settings?: RendererSettings;
	sources?: readonly MirroredSource[];
	times?: readonly MirroredTimes[];
	histories?: readonly HistoryUpdate[];
	/** Every extension's fields, and the ID of the one whose frame this is */
	extensions?: { readonly owner: string; readonly contributed: readonly ContributedFields[] };
	/** `ack` is the last command that Studio had applied, so the frame can ignore times from before its own changes */
	cursor?: {
		readonly ack: number;
		readonly timeline: MirroredTimeline;
		readonly view: TimeRange | undefined;
		readonly hover: number | undefined;
	};
};

/** A message from a scope, which Studio validates, see `requestSchema` in `host.ts` */
export type ScopeRequest =
	| { readonly type: 'watch'; readonly source: string; readonly name: string; readonly active: boolean }
	| { readonly type: 'seek'; readonly time: number; readonly sequence: number }
	| { readonly type: 'playback'; readonly playback: Timeline['playback']; readonly sequence: number }
	| { readonly type: 'view'; readonly range: TimeRange; readonly sequence: number }
	| { readonly type: 'hover'; readonly time: number | undefined; readonly sequence: number }
	/** Reads a file of the frame's own extension or a contributed field, answered with an `ExtensionFileReply` */
	| { readonly type: 'extensionFile'; readonly extension: string; readonly path: string; readonly reply: MessagePort }
	/** The scope is gone. Studio isn't told when a frame closes a port. */
	| { readonly type: 'close' };

export type ExtensionFileReply = { readonly data: Uint8Array } | { readonly error: string };

/** Studio's reply to the frame asking for a file */
export type RendererFile = { readonly name: string; readonly data: ArrayBuffer | undefined };
/** The first message Studio sends an extension that opens a renderer, `loader` is the source of `loader.js` */
export type RendererStart =
	| { readonly manifest: RendererManifest; readonly loader: string }
	| { readonly error: string };
