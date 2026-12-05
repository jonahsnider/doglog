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
import { useCameras } from '@/widgets/video/use-runs';

/** Play the time base's run's video from the camera picked, offered when the team has videos */
function RunVideoPicker({
	camera,
	isLabelHidden,
	setOption,
}: Pick<WidgetProps, 'setOption'> & { camera?: string; isLabelHidden?: boolean }) {
	const cameras = useCameras();
	if (cameras.length === 0) {
		return null;
	}
	return (
		<Selector
			label="Run video"
			isLabelHidden={isLabelHidden}
			size="sm"
			width="100%"
			placeholder="Choose a camera"
			options={cameras}
			value={camera !== undefined && cameras.includes(camera) ? camera : undefined}
			onChange={(next) => setOption('video', runVideoValue(next))}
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
	const cameras = useCameras();
	const [kind, setKind] = useState<string>(video?.kind === 'file' || video?.kind === 'run' ? video.kind : 'youtube');
	// Run videos are in a Cloud team's storage, which embeds don't have
	const offersRuns = !embedded && (cameras.length > 0 || video?.kind === 'run');
	const replace = (name: string | undefined, start = 0) => {
		if (name !== undefined) {
			setOption('video', name);
			startSyncing(paneId, start);
		}
	};
	return (
		<VStack gap={2}>
			<SegmentedControl label="Video source" size="sm" layout="fill" value={kind} onChange={setKind}>
				<SegmentedControlItem value="youtube" label="YouTube" />
				<SegmentedControlItem value="file" label="File" />
				{offersRuns && <SegmentedControlItem value="run" label="Run video" />}
			</SegmentedControl>
			{kind === 'youtube' && (
				<VideoLinkField
					value={video?.kind === 'youtube' || video?.kind === 'unsupported' ? value : ''}
					onReplace={replace}
				/>
			)}
			{kind === 'file' && (
				<HStack gap={2} vAlign="center">
					{video?.kind === 'file' && (
						<StackItem size="fill">
							<Text maxLines={1}>{video.name}</Text>
						</StackItem>
					)}
					<Button
						label={video?.kind === 'file' ? 'Replace…' : 'Choose file…'}
						icon={<FileVideoIcon />}
						size="sm"
						onClick={() => void chooseVideoFile(paneId).then((name) => replace(name))}
					/>
				</HStack>
			)}
			{kind === 'run' && (
				<RunVideoPicker camera={video?.kind === 'run' ? video.camera : undefined} isLabelHidden setOption={setOption} />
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
