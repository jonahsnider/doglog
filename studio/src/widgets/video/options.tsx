// The video widget's option controls, loaded with the registry. The widget itself is lazy, see `./video`.
import { Button } from '@astryxdesign/core/Button';
import { ButtonGroup } from '@astryxdesign/core/ButtonGroup';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import MoveHorizontalIcon from 'lucide-react/icons/move-horizontal';
import { lazy, Suspense } from 'react';
import { useSource } from '@/data/source';
import { formatTime } from '@/timeline/timeline';
import { TimeField } from '@/timeline/time-field';
import type { OptionControlProps } from '@/widgets/widget-type';
import { formatSync, parseSync, parseVideo } from '@/widgets/video/source';
import { frameLength, setMuted, startSyncing, stopSyncing, useMuted } from '@/widgets/video/state';

const VideoSourcePicker = lazy(async () => ({
	default: (await import('@/widgets/video/source-picker')).VideoSourcePicker,
}));

/** Which video the widget plays, picked from a YouTube link, a file, or a run's video, and whether it plays sound */
export function VideoControl({ paneId, values, setOption }: OptionControlProps) {
	const value = values['video'] ?? '';
	const video = parseVideo(value);
	const muted = useMuted(paneId);
	return (
		<VStack gap={2}>
			<HStack gap={2} vAlign="center" hAlign="between">
				<Text type="label">Video</Text>
				{value !== '' && (
					<Button
						label="Remove"
						variant="ghost"
						size="sm"
						onClick={() => {
							stopSyncing(paneId);
							setOption('video', undefined);
						}}
					/>
				)}
			</HStack>
			{/* Remounted when the video changes, so it shows the new one's kind and value */}
			<Suspense>
				<VideoSourcePicker key={value} paneId={paneId} value={value} setOption={setOption} />
			</Suspense>
			{video !== undefined && <Switch label="Play sound" value={!muted} onChange={(on) => setMuted(paneId, !on)} />}
		</VStack>
	);
}

/** A time in seconds from the start of the log or video */
function SecondsField({
	label,
	seconds,
	onChange,
}: {
	label: string;
	seconds: number;
	onChange: (seconds: number) => void;
}) {
	const text = formatTime(seconds * 1_000_000, 0);
	return (
		<HStack gap={1.5} vAlign="center">
			<Text type="supporting" color="secondary" aria-hidden>
				{label}
			</Text>
			<div style={{ width: 88 }}>
				{/* Remounted when the time changes, so it shows the new one */}
				<TimeField
					key={text}
					label={`${label} time`}
					text={text}
					start={0}
					onCommit={(time) => {
						if (time !== undefined) {
							onChange(time / 1_000_000);
						}
					}}
				/>
			</div>
		</HStack>
	);
}

const nudges = [
	{ label: '−0.1 s', description: 'Show the video 0.1 seconds earlier', by: -0.1 },
	{ label: '−1 frame', description: 'Show the video one frame earlier', by: -frameLength },
	{ label: '+1 frame', description: 'Show the video one frame later', by: frameLength },
	{ label: '+0.1 s', description: 'Show the video 0.1 seconds later', by: 0.1 },
];

/** The moment on the timeline and the moment in the video that are shown together, with nudges to fine-tune it */
export function SyncControl({ paneId, values, setOption, closeOptions }: OptionControlProps) {
	const source = useSource();
	if ((values['video'] ?? '') === '') {
		return undefined;
	}
	const sync = parseSync(values['sync'] ?? '');
	const set = (log: number, video: number) => setOption('sync', formatSync({ log, video }));
	return (
		<VStack gap={2}>
			<Text type="label">Sync</Text>
			<HStack gap={2} vAlign="center">
				<SecondsField label="Timeline" seconds={sync.log} onChange={(log) => set(log, sync.video)} />
				<Text color="secondary">=</Text>
				<SecondsField label="Video" seconds={sync.video} onChange={(video) => set(sync.log, video)} />
			</HStack>
			<ButtonGroup label="Nudge video" size="sm">
				{nudges.map((nudge) => (
					<Button
						key={nudge.label}
						label={nudge.label}
						aria-label={nudge.description}
						tooltip={nudge.description}
						onClick={() => set(sync.log, sync.video + nudge.by)}
					/>
				))}
			</ButtonGroup>
			<HStack>
				<Button
					label="Sync with timeline"
					icon={<MoveHorizontalIcon />}
					size="sm"
					isDisabled={source === undefined}
					onClick={() => {
						// Sync mode shows its controls under the video, so it closes the options
						closeOptions();
						startSyncing(paneId);
					}}
				/>
			</HStack>
		</VStack>
	);
}
