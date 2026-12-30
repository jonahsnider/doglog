import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import type { StyleXStyles } from '@stylexjs/stylex';
import { type Hotkey, useFormatForAria } from '@tanstack/react-hotkeys';
import { use } from 'react';
import { TooltipLabel } from '@/components/tooltip-label';
import { DashboardLockedContext } from '@/dashboards/lock-ui';
import { useSceneHintInput } from '@/widgets/use-scene-controls';

const views = ['2d', '3d'] as const;
export type View = (typeof views)[number];

/** A control for a widget's View option, ex. the robot and field widgets */
export function ViewToggle({
	view,
	onChange,
	shortcuts,
	xstyle,
}: {
	view: View;
	onChange: (view: View) => void;
	shortcuts?: Record<View, Hotkey>;
	xstyle?: StyleXStyles;
}) {
	const locked = use(DashboardLockedContext);
	const input = useSceneHintInput();
	const formatForAria = useFormatForAria();
	return (
		<SegmentedControl
			label="View"
			isDisabled={locked}
			size="sm"
			value={view}
			onChange={(value) => onChange(value === '2d' ? '2d' : '3d')}
			className="capture-invisible"
			xstyle={xstyle}
		>
			{views.map((value) => {
				const label = value.toUpperCase();
				const hotkey = locked ? undefined : shortcuts?.[value];
				return hotkey === undefined ? (
					<SegmentedControlItem key={value} value={value} label={label} />
				) : (
					<Tooltip
						key={value}
						content={<TooltipLabel label={label} shortcut={hotkey} />}
						isEnabled={input === 'pointer-with-keys'}
						focusTrigger="never"
						touchTrigger="none"
					>
						<SegmentedControlItem value={value} label={label} aria-keyshortcuts={formatForAria(hotkey)} />
					</Tooltip>
				);
			})}
		</SegmentedControl>
	);
}
