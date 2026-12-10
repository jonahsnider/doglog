// The video widget's options, see `widgetOptions.video`
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { withDeviceOptions } from '@/widgets/device-options';
import { setVideoPath } from '@/widgets/video/local-files';
import { SyncControl, VideoControl } from '@/widgets/video/options';
import { isAbsolutePath } from '@doglog/dashboards/widgets/video/paths';

export const videoOptions = withDeviceOptions(widgetDefinitions.video, {
	video: {
		control: VideoControl,
		// The desktop app opens videos by path, others can only be given a file's name, see the definition
		...(STUDIO_DESKTOP && {
			fromAgent: (value: string, paneId: string) => (isAbsolutePath(value) ? setVideoPath(paneId, value) : value),
		}),
	},
	sync: { control: SyncControl },
});
