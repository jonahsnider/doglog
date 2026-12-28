// How the video widget picks its video, shared by its options and the widget without a video. Lazy in the options,
// since it reads the team's runs from Cloud storage.
import { embedded } from '@/embed/mode';
import { Button } from '@astryxdesign/core/Button';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import FileVideoIcon from 'lucide-react/icons/file-video';
import { useRef, useState } from 'react';
import { isEnterKey } from '@/lib/keyboard';
import type { WidgetProps } from '@/widgets/widget-type';
import { chooseVideoFile } from '@/widgets/video/local-files';
import { parseVideo, runVideoValue } from '@/widgets/video/source';
import { startSyncing } from '@/widgets/video/state';
import { useVisibleEntries } from '@/data/data-store';
import { useCameras } from '@/widgets/video/use-runs';

function CameraPicker({
	kind,
	video,
	cameras,
	setOption,
}: Pick<WidgetProps, 'setOption'> & { kind: 'log' | 'run'; video: ReturnType<typeof parseVideo>; cameras: string[] }) {
	const camera = video?.kind === kind ? video.camera : undefined;
	if (cameras.length === 0) {
		return null;
	}
	return (
		<Selector
			label={kind === 'log' ? 'Log camera' : 'Run video'}
			isLabelHidden
			size="sm"
			width="100%"
			placeholder="Choose a camera"
			options={cameras}
			value={camera !== undefined && cameras.includes(camera) ? camera : undefined}
			onChange={(next) => setOption('video', kind === 'log' ? `log:${next}` : runVideoValue(next))}
		/>
	);
}

/**
 * The kind of video to pick, and the control for picking one of it, in the widget options and a widget without a video.
 * Only picking a video replaces the current one.
 */
export function VideoSourcePicker({
	paneId,
	value,
	setOption,
}: Pick<WidgetProps, 'paneId' | 'setOption'> & { value: string }) {
	const video = parseVideo(value);
	const logCameras = useLogCameras();
	const cameras = useCameras();
	const [kind, setKind] = useState<string>(video?.kind === 'unsupported' ? 'youtube' : (video?.kind ?? 'youtube'));
	const replace = (name: string | undefined, start = 0) => {
		if (name !== undefined) {
			setOption('video', name);
			startSyncing(paneId, start);
		}
	};
	return (
		<VStack gap={2}>
			<SourceTabs
				kind={kind}
				selected={video?.kind}
				hasLog={logCameras.length > 0}
				hasRuns={cameras.length > 0}
				onChange={setKind}
			/>
			{kind === 'youtube' && (
				<VideoLinkField
					value={video?.kind === 'youtube' || video?.kind === 'unsupported' ? value : ''}
					onReplace={replace}
				/>
			)}
			{kind === 'file' && (
				<FilePicker paneId={paneId} name={video?.kind === 'file' ? video.name : undefined} onReplace={replace} />
			)}
			{(kind === 'log' || kind === 'run') && (
				<CameraPicker kind={kind} video={video} cameras={kind === 'log' ? logCameras : cameras} setOption={setOption} />
			)}
		</VStack>
	);
}

/** The video's YouTube link, which replaces the video when it's changed to another link */
function VideoLinkField({
	value,
	onReplace,
}: {
	value: string;
	onReplace: (link: string, start: number | undefined) => void;
}) {
	const [text, setText] = useState(value);
	const [invalid, setInvalid] = useState(false);
	const canceled = useRef(false);
	return (
		<TextInput
			label="YouTube link"
			isLabelHidden
			size="sm"
			width="100%"
			placeholder="YouTube link"
			inputMode="url"
			hasSpellCheck={false}
			value={text}
			status={invalid ? { type: 'error', message: 'That isn’t a YouTube video’s link.' } : undefined}
			onChange={(next) => {
				setText(next);
				setInvalid(false);
			}}
			onPaste={(event) => {
				const pasted = event.clipboardData.getData('text').trim();
				const video = parseVideo(pasted);
				if (video?.kind === 'youtube') {
					event.preventDefault();
					onReplace(pasted, video.start);
				}
			}}
			onFocus={(event) => {
				if (event.target instanceof HTMLInputElement) {
					event.target.select();
				}
			}}
			onBlur={() => {
				const trimmed = text.trim();
				const video = parseVideo(trimmed);
				const wasCanceled = canceled.current;
				canceled.current = false;
				if (trimmed === value) {
					return;
				}
				if (video?.kind === 'youtube' && !wasCanceled) {
					onReplace(trimmed, video.start);
				} else {
					setText(value);
					setInvalid(false);
				}
			}}
			onKeyDown={(event) => {
				if (isEnterKey(event)) {
					const trimmed = text.trim();
					if (trimmed === value || parseVideo(trimmed)?.kind === 'youtube') {
						event.currentTarget.blur();
					} else {
						setInvalid(true);
					}
				} else if (event.key === 'Escape') {
					canceled.current = true;
					event.currentTarget.blur();
				}
			}}
		/>
	);
}

function useLogCameras() {
	const names = new Set<string>();
	const logs = useVisibleEntries();
	for (const { map } of logs) {
		for (const entry of map.values()) {
			if (entry.video) {
				names.add(entry.name);
			}
		}
	}
	return [...names];
}

function FilePicker({
	paneId,
	name,
	onReplace,
}: {
	paneId: string;
	name: string | undefined;
	onReplace: (name: string | undefined) => void;
}) {
	return (
		<HStack gap={2} vAlign="center">
			{name !== undefined && (
				<StackItem size="fill">
					<Text maxLines={1}>{name}</Text>
				</StackItem>
			)}
			<Button
				label={name === undefined ? 'Choose file…' : 'Replace…'}
				icon={<FileVideoIcon />}
				size="sm"
				onClick={() => void chooseVideoFile(paneId).then(onReplace)}
			/>
		</HStack>
	);
}

function SourceTabs({
	kind,
	selected,
	hasLog,
	hasRuns,
	onChange,
}: {
	kind: string;
	selected: string | undefined;
	hasLog: boolean;
	hasRuns: boolean;
	onChange: (kind: string) => void;
}) {
	const offersRuns = !embedded && (hasRuns || selected === 'run');
	return (
		<SegmentedControl label="Video source" size="sm" layout="fill" value={kind} onChange={onChange}>
			<SegmentedControlItem value="youtube" label="YouTube" />
			<SegmentedControlItem value="file" label="File" />
			{(hasLog || selected === 'log') && <SegmentedControlItem value="log" label="Log" />}
			{offersRuns && <SegmentedControlItem value="run" label="Run video" />}
		</SegmentedControl>
	);
}
