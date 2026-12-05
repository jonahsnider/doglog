import * as stylex from '@stylexjs/stylex';
import ClapperboardIcon from 'lucide-react/icons/clapperboard';
import { WidgetEmpty } from '@/widgets/widget-empty';
import type { WidgetProps } from '@/widgets/widget-type';
import { VideoSourcePicker } from '@/widgets/video/source-picker';

const styles = stylex.create({
	// As wide as in the widget options, so the source choices fit on one row
	picker: { width: 296, maxWidth: '100%' },
});

export function AddVideo({ paneId, setOption }: Pick<WidgetProps, 'paneId' | 'setOption'>) {
	return (
		<WidgetEmpty icon={<ClapperboardIcon />} title="Add a video" description="Or drop a video file here.">
			<div {...stylex.props(styles.picker)}>
				<VideoSourcePicker paneId={paneId} value="" setOption={setOption} />
			</div>
		</WidgetEmpty>
	);
}
