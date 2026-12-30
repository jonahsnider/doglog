// The widget options in the native apps, which draw them with their own controls, see `native-option-controls`
import { IconButton } from '@astryxdesign/core/IconButton';
import { Icon } from '@astryxdesign/core/Icon';
import { useSelector } from '@tanstack/react-store';
import SettingsIcon from 'lucide-react/icons/settings';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { cameraNames, cameraStreams } from '@/data/camera-streams';
import { useDataVersion } from '@/data/data-store';
import { useSource } from '@/data/source-store';
import { useMobileLayout } from '@/lib/mobile-layout';
import { nativeOptionSections } from '@/panes/native-option-controls';
import { showNativeOptions } from '@/panes/native-options-sheet';
import type { WidgetOptionsProps } from '@/panes/widget-options';
import { widgetOptionsPane } from '@/panes/widget-options-handle';
import { useRobotProjects } from '@/three/robot-projects';
import { useLogCameras } from '@/widgets/video/use-log-cameras';
import { useMuted } from '@/widgets/video/state';

type NativeWidgetOptionsProps = WidgetOptionsProps & {
	/** Whether the pane has its own header, instead of the app's toolbar having the button */
	hasButton: boolean;
};

export function NativeWidgetOptions({ hasButton, ...props }: NativeWidgetOptionsProps) {
	const open = useSelector(widgetOptionsPane, (shown) => shown === props.paneId);
	const button = useRef<HTMLButtonElement>(null);
	return (
		<>
			{hasButton && (
				<IconButton
					ref={button}
					label="Widget options"
					icon={<Icon icon={SettingsIcon} />}
					variant="ghost"
					onClick={() => widgetOptionsPane.set(props.paneId)}
				/>
			)}
			{open && <OpenOptions {...props} button={button} />}
		</>
	);
}

/** Keeps the app's controls up to date while they're open. It has nothing to show here. */
function OpenOptions({
	paneId,
	type,
	widget,
	bindings,
	disabled,
	onOptionChange,
	button,
}: WidgetOptionsProps & { button: RefObject<HTMLButtonElement | null> }) {
	// Inferred choices read samples, which change without their inputs changing
	'use no memo';
	const mobile = useMobileLayout();
	const streams = useSelector(cameraStreams);
	const source = useSource();
	const robots = useRobotProjects() ?? [];
	const logCameras = useLogCameras();
	const muted = useMuted(paneId);
	useDataVersion();
	// Until another video is picked
	const video = JSON.stringify(widget?.config);
	// react-doctor-disable-next-line react-doctor/rerender-state-only-in-handlers -- The app's controls depend on it
	const [videoKind, setVideoKind] = useState<{ kind: string; video: string }>();
	const sections = nativeOptionSections({
		paneId,
		type,
		widget,
		bindings,
		mobile,
		disabled,
		setOption: onOptionChange,
		device: {
			robots: robots.map(({ name, cloud }) => ({ name, cloud: cloud !== undefined })),
			cameras: source?.type === 'live' && source.status === 'connected' ? cameraNames(streams) : [],
			logCameras,
			hasSource: source !== undefined,
			muted,
			videoKind: videoKind?.video === video ? videoKind.kind : undefined,
			setVideoKind: (kind) => setVideoKind({ kind, video }),
			close: () => widgetOptionsPane.set(undefined),
		},
	});
	useEffect(() => {
		const { x, y, width, height } = button.current?.getBoundingClientRect() ?? {};
		showNativeOptions({
			pane: paneId,
			note: disabled ? 'Unlock the dashboard to change its options.' : undefined,
			anchor: x === undefined ? undefined : { x, y, width, height },
			sections,
		});
	});
	return null;
}
