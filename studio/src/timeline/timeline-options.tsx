import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuDivider,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSubMenu,
} from '@astryxdesign/core/DropdownMenu';
import GaugeIcon from 'lucide-react/icons/gauge';
import SlidersHorizontalIcon from 'lucide-react/icons/sliders-horizontal';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { annotationGroups, hiddenAnnotationGroups } from '@/timeline/annotations';
import { updateSettings, useSettings } from '@/settings';
import { playbackSpeeds, setSpeed } from '@/timeline/timeline';

const styles = stylex.create({
	// Ends the controls' row when they wrap
	compact: { marginInlineStart: 'auto' },
});

export function TimelineOptions({
	compact,
	speed,
	onOpenChange,
}: {
	compact: boolean;
	/** Offers the playback speed too, for phones where the timeline bar has no room for its own button */
	speed: number | undefined;
	onOpenChange: (open: boolean) => void;
}) {
	const groups = useSelector(annotationGroups);
	const hidden = useSelector(hiddenAnnotationGroups);
	const toggles = new Map(groups.map((group) => [group.key, group]));
	const { timelineAlerts, timelineCompress, timelineShifts } = useSettings();
	return (
		<DropdownMenu
			button={{
				label: 'Timeline options',
				isIconOnly: true,
				icon: <SlidersHorizontalIcon />,
				variant: 'ghost',
				tooltip: 'Timeline options',
				xstyle: compact && styles.compact,
			}}
			hasChevron={false}
			alignment="end"
			placement="above"
			onOpenChange={onOpenChange}
			className="capture-hidden"
		>
			{speed !== undefined && (
				<DropdownMenuSubMenu label="Playback speed" description={`${speed}x`} icon={GaugeIcon}>
					<DropdownMenuRadioGroup
						label="Playback speed"
						value={String(speed)}
						onChange={(value) => setSpeed(Number(value))}
					>
						{playbackSpeeds.map((value) => (
							<DropdownMenuRadioItem key={value} value={String(value)} label={`${value}x`} />
						))}
					</DropdownMenuRadioGroup>
				</DropdownMenuSubMenu>
			)}
			{speed !== undefined && <DropdownMenuDivider />}
			<DropdownMenuCheckboxItem
				label="Show alerts"
				value={timelineAlerts}
				onChange={(checked) => updateSettings({ timelineAlerts: checked })}
			/>
			<DropdownMenuCheckboxItem
				label="Show active hub shifts"
				value={timelineShifts}
				onChange={(checked) => updateSettings({ timelineShifts: checked })}
			/>
			<DropdownMenuCheckboxItem
				label="Skip idle time"
				value={timelineCompress}
				onChange={(checked) => updateSettings({ timelineCompress: checked })}
			/>
			{toggles.size > 0 && (
				<DropdownMenuSubMenu label="Annotations">
					{Array.from(toggles.values(), ({ key, group, extensionName }) => (
						<DropdownMenuCheckboxItem
							key={key}
							label={group}
							description={extensionName}
							value={!hidden.has(key)}
							onChange={(checked) => {
								const next = new Set(hidden);
								if (checked) {
									next.delete(key);
								} else {
									next.add(key);
								}
								hiddenAnnotationGroups.set(next);
							}}
						/>
					))}
				</DropdownMenuSubMenu>
			)}
		</DropdownMenu>
	);
}
