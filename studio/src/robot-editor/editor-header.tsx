import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
// The Robot editor page's header: its title, which robot is edited, and undoing and saving
import { IconButton } from '@astryxdesign/core/IconButton';
import { Selector } from '@astryxdesign/core/Selector';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import CloudIcon from 'lucide-react/icons/cloud';
import Redo2Icon from 'lucide-react/icons/redo-2';
import Undo2Icon from 'lucide-react/icons/undo-2';
import { shortcuts } from '@/commands/shortcuts';
import { TooltipLabel } from '@/components/tooltip-label';
import { dragRegion } from '@/desktop/title-bar';
import { type EditorSession, hasUnsavedChanges, redo, selectRobot, undo } from '@/robot-editor/editor-state';
import { RobotMenu } from '@/robot-editor/robot-menu';
import { SaveButton } from '@/robot-editor/save-controls';

const styles = stylex.create({
	header: {
		display: 'flex',
		flexShrink: 0,
		alignItems: 'center',
		gap: spacingVars['--spacing-2'],
		paddingInline: spacingVars['--spacing-3'],
		paddingBlock: spacingVars['--spacing-2'],
	},
	title: { margin: 0, fontSize: typeScaleVars['--text-label-size'], fontWeight: 600 },
	status: { color: colorVars['--color-text-secondary'], fontSize: typeScaleVars['--text-supporting-size'] },
	cloud: { flexShrink: 0, color: colorVars['--color-text-secondary'] },
	end: { display: 'flex', alignItems: 'center', gap: spacingVars['--spacing-1'], marginInlineStart: 'auto' },
});

export function EditorHeader({
	session,
	robotKey,
	models,
	onModelSaved,
	preparing,
	devices,
	onDevices,
}: {
	session: EditorSession;
	robotKey: string;
	models: readonly string[] | undefined;
	onModelSaved: () => void;
	/** Whether the model is still being prepared to highlight nodes */
	preparing: boolean;
	devices: boolean;
	onDevices: (devices: boolean) => void;
}) {
	return (
		// Leaves room for the macOS title bar, see `app-sidebar.css`
		<div {...dragRegion} data-title-bar-inset {...stylex.props(styles.header)}>
			<h1 {...stylex.props(styles.title)}>Robot editor</h1>
			<Selector
				label="Robot"
				isLabelHidden
				size="sm"
				value={robotKey}
				options={session.draft.map(({ key, json }) => ({ value: key, label: json.name }))}
				onChange={(key) => {
					if (key !== null) {
						selectRobot(key);
					}
				}}
			/>
			{session.project.cloud && (
				<Tooltip content="Saves to your team's Cloud project">
					<CloudIcon aria-label="Cloud robot" size={16} {...stylex.props(styles.cloud)} />
				</Tooltip>
			)}
			<RobotMenu models={models} onModelSaved={onModelSaved} />
			<SegmentedControl
				size="sm"
				label="View"
				value={devices ? 'devices' : 'model'}
				onChange={(value) => onDevices(value === 'devices')}
			>
				<SegmentedControlItem value="model" label="Model" />
				<SegmentedControlItem value="devices" label="Devices" />
			</SegmentedControl>
			{!devices && preparing && <span {...stylex.props(styles.status)}>Preparing to highlight nodes…</span>}
			<div {...stylex.props(styles.end)}>
				<Tooltip content={<TooltipLabel label="Undo" shortcut={shortcuts.undo} />}>
					<IconButton
						label="Undo"
						icon={<Undo2Icon />}
						variant="ghost"
						size="sm"
						isDisabled={session.past.length === 0}
						onClick={undo}
					/>
				</Tooltip>
				<Tooltip content={<TooltipLabel label="Redo" shortcut={shortcuts.redo} />}>
					<IconButton
						label="Redo"
						icon={<Redo2Icon />}
						variant="ghost"
						size="sm"
						isDisabled={session.future.length === 0}
						onClick={redo}
					/>
				</Tooltip>
				<SaveButton unsaved={hasUnsavedChanges(session)} />
			</div>
		</div>
	);
}
