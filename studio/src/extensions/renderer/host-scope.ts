// Keeps the stores of one scope in an extension's frame in step with Studio's, and applies what its widgets ask for
import * as z from 'zod';
import { getTimeRange, subscribeData, subscribeVisibleEntries } from '@/data/data-store';
import { getSources, subscribeSource } from '@/data/source-store';
import { colorModeStore, preferredUnitsStore, settingsStore } from '@/settings';
import { getHoverTime, setHoverTime, subscribeHover } from '@/timeline/hover';
import { getTimeline, goLive, seek, stopFollowing, subscribeTimeline, togglePlayback } from '@/timeline/timeline';
import { getViewRange, resetView, setViewRange, subscribeView } from '@/widgets/graph/view';
import { contributedFields } from '../fields';
import { filesOf } from '../files';
import { getExtensions, watchExtensions } from '../manager';
import { assetPath } from '../manifest';
import { describeSources, historyUpdate, type Sent, shownSources } from './host-data';
import type { ExtensionFileReply, HistoryUpdate, RendererSettings, RendererUpdate, ScopeRequest } from './protocol';

const sequence = z.int().nonnegative();
const requestSchema: z.ZodType<ScopeRequest> = z.discriminatedUnion('type', [
	z.object({ type: z.literal('watch'), source: z.string(), name: z.string(), active: z.boolean() }),
	z.object({ type: z.literal('seek'), time: z.number(), sequence }),
	z.object({ type: z.literal('playback'), playback: z.enum(['paused', 'playing', 'following']), sequence }),
	z.object({
		type: z.literal('view'),
		range: z.object({ start: z.number(), end: z.number() }).refine(({ start, end }) => end > start),
		sequence,
	}),
	z.object({ type: z.literal('close') }),
	z.object({
		type: z.literal('extensionFile'),
		extension: z.string(),
		path: assetPath,
		reply: z.instanceof(MessagePort),
	}),
	z.object({ type: z.literal('hover'), time: z.union([z.number(), z.undefined()]), sequence }),
]);

type FileRequest = Extract<ScopeRequest, { type: 'extensionFile' }>;

function currentSettings(): RendererSettings {
	const { themePreset, themeColor, frcColors, highContrast, visualizationPalette, reduceMotion, naturalScrolling } =
		settingsStore.get();
	return {
		themePreset,
		themeColor,
		frcColors,
		highContrast,
		visualizationPalette,
		reduceMotion,
		naturalScrolling,
		units: preferredUnitsStore.get(),
		theme: colorModeStore.get(),
	};
}

function setPlayback(playback: ReturnType<typeof getTimeline>['playback']): void {
	const { playback: current } = getTimeline();
	if (playback === current) {
		return;
	}
	if (playback === 'following') {
		goLive();
	} else if (current === 'following') {
		stopFollowing();
	} else {
		togglePlayback();
	}
}

/** Frames can read their own extension's files, and the files of fields every widget can show */
function readExtensionFile(owner: string, { extension: id, path }: FileRequest): Promise<Uint8Array> {
	const extension = getExtensions().find(({ active, manifest }) => active && manifest.id === id);
	const isField = extension?.manifest.fields?.some(({ image, model }) => path === image || path === model) === true;
	if (!extension || (id !== owner && !isField)) {
		throw new Error('File missing.');
	}
	return filesOf(extension).read(path);
}

async function sendExtensionFile(owner: string, request: FileRequest): Promise<void> {
	let reply: ExtensionFileReply;
	try {
		reply = { data: await readExtensionFile(owner, request) };
	} catch (error) {
		reply = { error: error instanceof Error ? error.message : String(error) };
	}
	request.reply.postMessage(reply, []);
	request.reply.close();
}

/**
 * Keeps one copy of Studio's stores in a frame up to date. `isShown` is whether the frame can be seen, and `onClose` is
 * called once the frame is done with it.
 */
export function connectScope(port: MessagePort, extensionId: string, isShown: () => boolean, onClose: () => void) {
	const watched = new Map<string, { source: string; name: string; sent: Sent | undefined }>();
	let previous:
		| { sources: unknown; maps: readonly unknown[]; settings: string; times: string; cursor: string; fields: string }
		| undefined;
	let ack = 0;
	let frame: number | undefined;
	let hovered: number | undefined;

	function flush(): void {
		frame = undefined;
		if (!isShown()) {
			return;
		}
		const update: RendererUpdate = { type: 'update' };
		const shown = shownSources();
		const maps = shown.map(({ map }) => map);
		const sources = getSources();
		const settings = currentSettings();
		const settingsKey = JSON.stringify(settings);
		const times = shown.map(({ id, data }) => ({
			source: id,
			range: data.timeRange && { start: data.timeRange.start, end: data.timeRange.end },
			gaps: data.gaps,
			disconnectedAt: data.disconnectedAt,
		}));
		const timesKey = JSON.stringify(times);
		const { time, playback, speed, playbackRate, live } = getTimeline();
		const cursor = {
			ack,
			timeline: { time, playback, speed, playbackRate, live },
			view: getViewRange(),
			hover: getHoverTime(),
		};
		const cursorKey = JSON.stringify(cursor);
		if (previous?.settings !== settingsKey) {
			update.settings = settings;
		}
		if (
			previous?.sources !== sources ||
			previous.maps.length !== maps.length ||
			maps.some((map, index) => map !== previous?.maps[index])
		) {
			update.sources = describeSources(shown);
		}
		// New sources in the frame start without times
		if (update.sources || previous?.times !== timesKey) {
			update.times = times;
		}
		if (previous?.cursor !== cursorKey) {
			update.cursor = cursor;
		}
		const contributed = contributedFields();
		const fieldsKey = JSON.stringify(contributed);
		if (previous?.fields !== fieldsKey) {
			update.extensions = { owner: extensionId, contributed };
		}
		const histories: HistoryUpdate[] = [];
		const transfer: Transferable[] = [];
		for (const [key, entry] of watched) {
			if (!shown.some(({ id }) => id === entry.source)) {
				// The frame forgets the source too, and watches its entries again if it returns
				watched.delete(key);
				continue;
			}
			const samples = shown.find(({ id }) => id === entry.source)?.map.get(entry.name)?.samples;
			const next = samples && historyUpdate(entry.source, entry.name, samples, entry.sent);
			if (samples && next) {
				entry.sent = { samples, rewrites: samples.rewrites, length: samples.length };
				histories.push(next.update);
				transfer.push(...next.transfer);
			}
		}
		if (histories.length > 0) {
			update.histories = histories;
		}
		previous = { sources, maps, settings: settingsKey, times: timesKey, cursor: cursorKey, fields: fieldsKey };
		if (Object.keys(update).length > 1) {
			port.postMessage(update, transfer);
		}
	}
	/** Let go of closed and replaced data right away, since a hidden frame can go without an update for a long time */
	function release(): void {
		const shown = shownSources();
		for (const entry of watched.values()) {
			const samples = shown.find(({ id }) => id === entry.source)?.map.get(entry.name)?.samples;
			if (entry.sent && entry.sent.samples !== samples) {
				entry.sent = undefined;
			}
		}
		if (previous) {
			previous.sources = undefined;
			previous.maps = [];
		}
		schedule();
	}
	function schedule(): void {
		if (frame === undefined && isShown()) {
			frame = requestAnimationFrame(flush);
		}
	}
	function handle({ data }: MessageEvent<unknown>): void {
		const result = requestSchema.safeParse(data);
		if (!result.success) {
			return;
		}
		const request = result.data;
		if (request.type === 'close') {
			dispose();
			onClose();
			return;
		}
		if (request.type === 'extensionFile') {
			void sendExtensionFile(extensionId, request);
			return;
		}
		if (request.type === 'watch') {
			const { source, name, active } = request;
			const key = JSON.stringify([source, name]);
			if (active) {
				watched.set(key, { source, name, sent: undefined });
			} else {
				watched.delete(key);
			}
			schedule();
			return;
		}
		ack = Math.max(ack, request.sequence);
		if (request.type === 'seek') {
			seek(request.time);
		} else if (request.type === 'playback') {
			setPlayback(request.playback);
		} else if (request.type === 'hover') {
			hovered = request.time;
			setHoverTime(hovered);
		} else {
			const { range } = request;
			const all = getTimeRange();
			if (!getTimeline().live && all && range.start <= all.start && range.end >= all.end) {
				// Showing everything keeps showing everything as more loads
				resetView();
			} else {
				setViewRange(range);
			}
		}
		schedule();
	}

	const unsubscribes = [
		subscribeData(schedule),
		subscribeVisibleEntries(release),
		subscribeSource(release),
		subscribeTimeline(schedule),
		subscribeView(schedule),
		subscribeHover(schedule),
		watchExtensions(schedule),
		settingsStore.subscribe(schedule).unsubscribe,
		preferredUnitsStore.subscribe(schedule).unsubscribe,
		colorModeStore.subscribe(schedule).unsubscribe,
	];
	function dispose(): void {
		if (frame !== undefined) {
			cancelAnimationFrame(frame);
		}
		for (const unsubscribe of unsubscribes) {
			unsubscribe();
		}
		watched.clear();
		if (hovered !== undefined && getHoverTime() === hovered) {
			// The pointer can't leave a widget that's gone
			setHoverTime(undefined);
		}
		port.removeEventListener('message', handle);
		port.close();
	}
	port.addEventListener('message', handle);
	port.start();
	schedule();
	return { schedule, dispose };
}
