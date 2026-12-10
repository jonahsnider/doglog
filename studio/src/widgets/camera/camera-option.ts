import { cameraNames, cameraStreams } from '@/data/camera-streams';
import { getSource } from '@/data/source-store';
import { panes } from '@doglog/dashboards/panes/layout';
import { CameraOptionControl } from '@/widgets/camera/options';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { withDeviceOptions } from '@/widgets/device-options';
import { pickedOption } from '@doglog/dashboards/widgets/options';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

const option = widgetOptions.camera.camera;

export const cameraOptions = withDeviceOptions(widgetDefinitions.camera, {
	camera: {
		// A camera no other camera widget shows, from the robot connected live
		initial: (layout) => {
			const source = getSource();
			if (source?.type !== 'live' || source.status !== 'connected') {
				return undefined;
			}
			const used = new Set(
				panes(layout).map(({ widget }) => (widget?.type === 'camera' ? pickedOption(widget, option) : undefined)),
			);
			return cameraNames(cameraStreams.get()).find((name) => !used.has(name));
		},
		control: CameraOptionControl,
	},
});
