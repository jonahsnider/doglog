import { type CSSProperties, forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { type MountOptions, mountStudio, type StudioEmbed } from './index.ts';
import type {
	EmbedDashboard,
	EmbedEvents,
	EmbedOptions,
	EmbedSource,
	PlaybackState,
	SourceStatus,
} from './protocol.ts';

export type StudioEmbedProps = {
	/** The embed page, `https://doglog.studio/embed/` by default. Changing it mounts a new embed. */
	url?: string;
	/** Whether the browser's agent can use the embed's agent commands. Changing it mounts a new embed. */
	agents?: boolean;
	options?: EmbedOptions;
	dashboards?: EmbedDashboard[];
	/** The dashboard to show, by its ID */
	shownDashboard?: string;
	/** In order, the first is the time base. Sources are matched by `id`, so only ones that changed are opened again. */
	sources?: EmbedSource[];
	/** Set it when playback changes or the host seeks, not on every frame, see `PlaybackState` */
	playback?: PlaybackState;
	onPlaybackChange?: (playback: PlaybackState) => void;
	onTimeRangeChange?: (range: EmbedEvents['timerange']) => void;
	onSourceChange?: (source: SourceStatus) => void;
	onDashboardsChange?: (dashboards: EmbedDashboard[]) => void;
	onDashboardShown?: (id: string) => void;
	onKey?: (key: EmbedEvents['key']) => void;
	onUpdateAvailable?: () => void;
	onReconnect?: () => void;
	onError?: (error: EmbedEvents['error']) => void;
	className?: string;
	style?: CSSProperties;
};

type Callbacks = Pick<
	StudioEmbedProps,
	| 'onPlaybackChange'
	| 'onTimeRangeChange'
	| 'onSourceChange'
	| 'onDashboardsChange'
	| 'onDashboardShown'
	| 'onKey'
	| 'onUpdateAvailable'
	| 'onReconnect'
	| 'onError'
>;

const ignore = () => {};

/** DogLog Studio in an iframe. Its ref is the same object `mountStudio()` returns, for commands that aren't props. */
export const StudioEmbedFrame = forwardRef<StudioEmbed | undefined, StudioEmbedProps>(function StudioEmbedFrame(
	{ url, agents, options, dashboards, shownDashboard, sources, playback, className, style, ...callbacks },
	ref,
) {
	const container = useRef<HTMLDivElement>(null);
	const [embed, setEmbed] = useState<StudioEmbed>();
	const latest = useRef<Callbacks>(callbacks);
	latest.current = callbacks;

	useImperativeHandle(ref, () => embed, [embed]);

	useEffect(() => {
		// Props are sent by the effects below once the embed is set, which keeps them in sync with later changes
		const mountOptions: MountOptions = {};
		if (url !== undefined) {
			mountOptions.url = url;
		}
		if (agents !== undefined) {
			mountOptions.agents = agents;
		}
		const mounted = mountStudio(container.current!, mountOptions);
		const unsubscribes = [
			mounted.on('playback', (data) => latest.current.onPlaybackChange?.(data)),
			mounted.on('timerange', (data) => latest.current.onTimeRangeChange?.(data)),
			mounted.on('source', (data) => latest.current.onSourceChange?.(data)),
			mounted.on('dashboards', (data) => latest.current.onDashboardsChange?.(data)),
			mounted.on('dashboard', (data) => latest.current.onDashboardShown?.(data.id)),
			mounted.on('key', (data) => latest.current.onKey?.(data)),
			mounted.on('updateavailable', () => latest.current.onUpdateAvailable?.()),
			mounted.on('reconnect', () => latest.current.onReconnect?.()),
			mounted.on('error', (data) => latest.current.onError?.(data)),
		];
		setEmbed(mounted);
		return () => {
			for (const unsubscribe of unsubscribes) {
				unsubscribe();
			}
			mounted.destroy();
			setEmbed(undefined);
		};
	}, [url, agents]);

	useEffect(() => {
		embed?.setOptions(options ?? {}).catch(ignore);
	}, [embed, options]);
	useEffect(() => {
		if (dashboards !== undefined) {
			embed?.setDashboards(dashboards).catch(ignore);
		}
	}, [embed, dashboards]);
	useEffect(() => {
		if (shownDashboard !== undefined) {
			embed?.showDashboard(shownDashboard).catch(ignore);
		}
	}, [embed, shownDashboard]);
	useEffect(() => {
		// Errors are also sent as `source` events
		embed?.setSources(sources ?? []).catch(ignore);
	}, [embed, sources]);
	useEffect(() => {
		if (playback !== undefined) {
			embed?.setPlayback(playback).catch(ignore);
		}
	}, [embed, playback]);

	return <div ref={container} className={className} style={style} />;
});
