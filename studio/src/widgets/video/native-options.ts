// The video widget's options in the native apps, like the web's `VideoControl` and `SyncControl`
import type { NativeChoice, NativeControl, NativeOptionsInput, NativeSection } from '@/panes/native-option-types';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';
import { formatTime } from '@/timeline/timeline';
import { parseTime } from '@/timeline/parse-time';
import { cameraControl } from '@/widgets/camera/native-options';
import { chooseVideoFile } from '@/widgets/video/local-files';
import { nudges } from '@/widgets/video/nudges';
import { formatSync, parseSync, parseVideo, type Sync } from '@/widgets/video/source';
import { setMuted, startSyncing, stopSyncing } from '@/widgets/video/state';

const text = { type: 'string' } as const;

/** Like the web's `VideoSourcePicker`. Picking another video starts Sync mode, whose controls are in the widget. */
function videoControls({ paneId, device, setOption }: NativeOptionsInput, value: string): NativeControl[] {
	const video = parseVideo(value);
	const kind = device.videoKind ?? (video?.kind === 'unsupported' ? 'youtube' : (video?.kind ?? 'youtube'));
	const replace = (next: string, start = 0) => {
		setOption('video', next);
		startSyncing(paneId, start);
		device.close();
	};
	const choose = async () => {
		const name = await chooseVideoFile(paneId);
		if (name !== undefined) {
			replace(name);
		}
	};
	const kinds: NativeChoice[] = [
		{ id: 'youtube', label: 'YouTube' },
		{ id: 'file', label: 'File' },
	];
	if (device.logCameras.length > 0 || video?.kind === 'log') {
		kinds.push({ id: 'log', label: 'Log' });
	}
	// Native apps can't play runs' videos, but a dashboard from another device can have one
	if (video?.kind === 'run') {
		kinds.push({ id: 'run', label: 'Run video' });
	}
	const controls: NativeControl[] = [
		{
			id: 'source',
			label: 'Source',
			kind: 'choice',
			segmented: true,
			value: kind,
			choices: kinds,
			set(next) {
				device.setVideoKind(String(next));
				return undefined;
			},
		},
	];
	switch (kind) {
		case 'youtube':
			controls.push({
				id: 'link',
				label: 'YouTube link',
				kind: 'value',
				schema: text,
				keyboard: 'url',
				value: video?.kind === 'youtube' || video?.kind === 'unsupported' ? value : '',
				set(next) {
					const link = String(next).trim();
					const picked = parseVideo(link);
					if (picked?.kind !== 'youtube') {
						return 'That isn’t a YouTube video’s link.';
					}
					if (link !== value) {
						replace(link, picked.start);
					}
					return undefined;
				},
			});
			break;
		case 'file':
			if (video?.kind === 'file') {
				controls.push({ id: 'name', label: 'File', kind: 'value', schema: text, value: video.name, readOnly: true });
			}
			controls.push({
				id: 'choose',
				label: video?.kind === 'file' ? 'Replace…' : 'Choose file…',
				kind: 'button',
				closes: true,
				set() {
					void choose();
					return undefined;
				},
			});
			break;
		case 'log':
			controls.push(
				cameraControl(
					{ id: 'camera', label: 'Camera', value: video?.kind === 'log' ? video.camera : '' },
					device.logCameras,
					(camera) => setOption('video', `log:${camera}`),
				),
			);
			break;
		case 'run':
			if (video?.kind === 'run') {
				controls.push({
					id: 'camera',
					label: 'Camera',
					kind: 'value',
					schema: text,
					value: video.camera,
					readOnly: true,
				});
			}
			break;
	}
	if (video !== undefined && video.kind !== 'log') {
		controls.push({
			id: 'sound',
			label: 'Play sound',
			kind: 'value',
			schema: { type: 'boolean' },
			value: !device.muted,
			set(on) {
				setMuted(paneId, on !== true);
				return undefined;
			},
		});
	}
	if (value !== '') {
		controls.push({
			id: 'remove',
			label: 'Remove video',
			kind: 'button',
			destructive: true,
			set() {
				stopSyncing(paneId);
				setOption('video', undefined);
				return undefined;
			},
		});
	}
	return controls;
}

/** The moment on the timeline and the moment in the video that are shown together, like the web's `SyncControl` */
function syncControls({ paneId, device, setOption }: NativeOptionsInput, value: string): NativeControl[] {
	const sync = parseSync(value);
	const change = (next: Partial<Sync>) => setOption('sync', formatSync({ ...sync, ...next }));
	const time = (id: 'log' | 'video', label: string): NativeControl => {
		const shown = formatTime(sync[id] * 1_000_000, 0);
		return {
			id: `sync:${id}`,
			label,
			kind: 'value',
			schema: text,
			keyboard: 'time',
			value: shown,
			set(next) {
				// The same time it already showed would round to the hundredth
				if (next === shown) {
					return undefined;
				}
				const picked = parseTime(String(next), 0);
				if (picked === undefined) {
					return 'Enter a time, ex. 1:05.5.';
				}
				change({ [id]: picked / 1_000_000 });
				return undefined;
			},
		};
	};
	return [
		time('log', 'Timeline'),
		time('video', 'Video'),
		{
			id: 'nudge',
			label: 'Nudge video',
			kind: 'buttons',
			buttons: nudges.map(({ label, description }) => ({ label, description })),
			set(index) {
				const nudge = nudges[Number(index)];
				if (nudge) {
					change({ video: sync.video + nudge.by });
				}
				return undefined;
			},
		},
		{
			id: 'sync',
			label: 'Sync with timeline',
			kind: 'button',
			disabled: !device.hasSource,
			closes: true,
			set() {
				startSyncing(paneId);
				return undefined;
			},
		},
	];
}

export function videoSections(input: NativeOptionsInput, values: OptionValues): NativeSection[] {
	const video = values['video'] ?? '';
	const controls = videoControls(input, video);
	return video === '' || parseVideo(video)?.kind === 'log'
		? [{ title: 'Video', controls }]
		: [
				{ title: 'Video', controls },
				{ title: 'Sync', controls: syncControls(input, values['sync'] ?? '') },
			];
}
