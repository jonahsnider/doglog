// The widget options in the native apps, which draw them with their own controls, see `native-option-controls`
import { useSelector } from '@tanstack/react-store';
import { useEffect, useState } from 'react';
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

export function NativeWidgetOptions(props: WidgetOptionsProps) {
	const open = useSelector(widgetOptionsPane, (shown) => shown === props.paneId);
	return open && <OpenOptions {...props} />;
}

/** Keeps the app's controls up to date while they're open. It has nothing to show here. */
function OpenOptions({ paneId, type, widget, bindings, disabled, onOptionChange }: WidgetOptionsProps) {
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
		showNativeOptions({
			pane: paneId,
			note: disabled ? 'These options can’t be changed while the dashboard is locked.' : undefined,
			sections,
		});
	});
	return null;
}
