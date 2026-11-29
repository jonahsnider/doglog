// Tools over the Robot editor's 3D view: what dragging does, and playing the parts' range of motion
import { Button } from '@astryxdesign/core/Button';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { colorVars, radiusVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import { type Hotkey, useHotkey } from '@tanstack/react-hotkeys';
import { useSelector } from '@tanstack/react-store';
import MousePointer2Icon from 'lucide-react/icons/mouse-pointer-2';
import Move3dIcon from 'lucide-react/icons/move-3d';
import PauseIcon from 'lucide-react/icons/pause';
import PlayIcon from 'lucide-react/icons/play';
import Rotate3dIcon from 'lucide-react/icons/rotate-3d';
import SquareDashedMousePointerIcon from 'lucide-react/icons/square-dashed-mouse-pointer';
import type { ReactNode } from 'react';
import { TooltipLabel } from '@/components/tooltip-label';
import { boxAtom, playingAtom, snapAtom, type Tool, toolAtom } from '@/robot-editor/editor-state';
import { sweptAxes } from '@/robot-editor/motion';
import type { RobotJson } from '@/three/project-schema';

const styles = stylex.create({
	toolbar: {
		position: 'absolute',
		insetInline: 0,
		bottom: spacingVars['--spacing-2'],
		display: 'flex',
		flexDirection: 'column',
		alignItems: 'center',
		gap: spacingVars['--spacing-1'],
		pointerEvents: 'none',
	},
	row: { display: 'flex', alignItems: 'center', gap: spacingVars['--spacing-1'], pointerEvents: 'auto' },
	box: {
		position: 'absolute',
		borderWidth: 1,
		borderStyle: 'solid',
		borderColor: colorVars['--color-accent'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 12%, transparent)`,
		pointerEvents: 'none',
	},
	crossing: { borderStyle: 'dashed' },
	hint: {
		paddingBlock: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-2'],
		borderRadius: radiusVars['--radius-element'],
		backgroundColor: colorVars['--color-background-muted'],
		fontSize: typeScaleVars['--text-supporting-size'],
	},
});

const tools: readonly { value: Tool; label: string; key: Hotkey; icon: ReactNode }[] = [
	{ value: 'select', label: 'Select', key: 'V', icon: <MousePointer2Icon /> },
	{ value: 'box', label: 'Box select', key: 'B', icon: <SquareDashedMousePointerIcon /> },
	{ value: 'translate', label: 'Move', key: 'G', icon: <Move3dIcon /> },
	{ value: 'rotate', label: 'Rotate', key: 'R', icon: <Rotate3dIcon /> },
];

export function StageToolbar({ robot }: { robot: RobotJson }) {
	const tool = useSelector(toolAtom);
	const snapping = useSelector(snapAtom);
	const box = useSelector(boxAtom);
	const playing = useSelector(playingAtom);
	const moves = Object.values(robot.parts ?? {}).some((part) => sweptAxes(part).length > 0);
	useHotkey('V', () => toolAtom.set('select'));
	useHotkey('B', () => toolAtom.set('box'));
	useHotkey('G', () => toolAtom.set('translate'));
	useHotkey('R', () => toolAtom.set('rotate'));
	return (
		<>
			{box && (
				<div
					{...stylex.props(styles.box, box.crossing && styles.crossing)}
					style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
				/>
			)}
			<div {...stylex.props(styles.toolbar)}>
				{snapping !== undefined && (
					<span {...stylex.props(styles.hint)}>Click the robot where {snapping}&apos;s pivot goes</span>
				)}
				<div {...stylex.props(styles.row)}>
					<SegmentedControl
						label="Tool"
						size="lg"
						value={tool}
						onChange={(value) => toolAtom.set(tools.find((option) => option.value === value)?.value ?? 'select')}
					>
						{tools.map(({ value, label, key, icon }) => (
							<Tooltip key={value} content={<TooltipLabel label={label} shortcut={key} />}>
								<SegmentedControlItem value={value} label={label} isLabelHidden icon={icon} />
							</Tooltip>
						))}
					</SegmentedControl>
					<Button
						label={playing ? 'Pause motion' : 'Play motion'}
						icon={playing ? <PauseIcon /> : <PlayIcon />}
						isIconOnly
						size="lg"
						variant={playing ? 'primary' : undefined}
						isDisabled={!moves && !playing}
						tooltip={
							moves
								? 'Play motion: move each part between its limits and back'
								: 'Set both limits on an axis of a part to preview its motion'
						}
						onClick={() => playingAtom.set(!playing)}
					/>
				</div>
			</div>
		</>
	);
}
