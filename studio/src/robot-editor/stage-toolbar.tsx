// Tools over the Robot editor's 3D view: what dragging does, and previewing the parts' range of motion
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
import { type Claims, selectedPart } from '@/robot-editor/editor-model';
import { boxAtom, playingAtom, selectionAtom, snapAtom, type Tool, toolAtom } from '@/robot-editor/editor-state';
import { sweptAxes } from '@/robot-editor/motion';
import type { RobotJson } from '@doglog/dashboards/three/project-schema';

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

/** What Move and Rotate drag, see `EditorGizmo()`: the selected part's pivot, or the whole model on its mount */
function gizmoLabel(label: string, value: Tool, part: string | undefined): string {
	if (value !== 'translate' && value !== 'rotate') {
		return label;
	}
	return part === undefined ? `${label} model` : `${label} ${part}'s pivot`;
}

/** Previews the parts' range of motion, see "Preview range of motion" in the spec */
function PreviewButton({ robot }: { robot: RobotJson }) {
	const playing = useSelector(playingAtom);
	const moves = Object.values(robot.parts ?? {}).some((part) => sweptAxes(part).length > 0);
	useHotkey('Space', () => playingAtom.set(!playing), { requireReset: true, enabled: moves || playing });
	return moves || playing ? (
		<Tooltip content={<TooltipLabel label={playing ? 'Stop preview' : 'Preview motion'} shortcut="Space" />}>
			<Button
				label={playing ? 'Stop preview' : 'Preview motion'}
				icon={playing ? <PauseIcon /> : <PlayIcon />}
				isIconOnly
				size="lg"
				variant={playing ? 'primary' : undefined}
				onClick={() => playingAtom.set(!playing)}
			/>
		</Tooltip>
	) : (
		// Its own tooltip shows while it's disabled
		<Button
			label="Preview motion"
			icon={<PlayIcon />}
			isIconOnly
			size="lg"
			isDisabled
			tooltip="Set both limits on an axis of a part to preview its motion"
		/>
	);
}

export function StageToolbar({ robot, claims }: { robot: RobotJson; claims: Claims }) {
	const tool = useSelector(toolAtom);
	const selection = useSelector(selectionAtom);
	const index = selectedPart(robot, claims, selection);
	const partName = index === undefined ? undefined : Object.keys(robot.parts ?? {})[index];
	const snapping = useSelector(snapAtom);
	const box = useSelector(boxAtom);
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
							<Tooltip key={value} content={<TooltipLabel label={gizmoLabel(label, value, partName)} shortcut={key} />}>
								<SegmentedControlItem
									value={value}
									label={gizmoLabel(label, value, partName)}
									isLabelHidden
									icon={icon}
								/>
							</Tooltip>
						))}
					</SegmentedControl>
					<PreviewButton robot={robot} />
				</div>
			</div>
		</>
	);
}
