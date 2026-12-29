import { Code } from '@astryxdesign/core/Code';
import { Icon } from '@astryxdesign/core/Icon';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu, DropdownMenuItem } from '@astryxdesign/core/DropdownMenu';
import { ListItem } from '@astryxdesign/core/List';
import {
	colorVars,
	fontWeightVars,
	radiusVars,
	spacingVars,
	typeScaleVars,
} from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import CloudIcon from 'lucide-react/icons/cloud';
import PlusIcon from 'lucide-react/icons/plus';
import { useEffect, useRef, useState } from 'react';
import { ConfirmCloudDialog } from '@/cloud/confirm-cloud-action';
import { cloudSessionStore } from '@/cloud/session';
import { SettingsGroup } from '@/components/settings-group';
import { useMobileLayout } from '@/lib/mobile-layout';
import { reducesMotion } from '@/lib/motion';
import {
	addRobotProject,
	cantAddRobotProjects,
	supportsProjectFolders,
	useRobotProjectFolders,
} from '@/three/robot-projects';
import { newCloudRobot, removeFromCloud, saveToFolder } from '@/widgets/robot/cloud-project-actions';
import { type Confirm, ProjectRow } from '@/widgets/robot/robot-project-row';

const styles = stylex.create({
	root: { position: 'relative' },
	dropZone: {
		pointerEvents: 'none',
		position: 'absolute',
		inset: 0,
		display: 'grid',
		placeItems: 'center',
		borderWidth: 2,
		borderStyle: 'dashed',
		borderColor: colorVars['--color-accent'],
		borderRadius: radiusVars['--radius-container'],
		backgroundColor: `color-mix(in srgb, ${colorVars['--color-accent']} 8%, transparent)`,
		backdropFilter: 'blur(4px)',
	},
	dropLabel: {
		paddingInline: spacingVars['--spacing-3'],
		paddingBlock: spacingVars['--spacing-1-5'],
		borderRadius: radiusVars['--radius-full'],
		backgroundColor: colorVars['--color-accent'],
		color: colorVars['--color-on-accent'],
		textAlign: 'center',
		fontSize: typeScaleVars['--text-label-size'],
		fontWeight: fontWeightVars['--font-weight-medium'],
		lineHeight: '1.25rem',
	},
});

/**
 * The robot projects the user added and the team's Cloud projects, to add, share, and remove them without a robot
 * widget. Shows that dropping adds a project while `dragging`, see `useRobotProjectDrop()`.
 */
export function RobotProjectsSetting({ dragging }: { dragging: boolean }) {
	const folders = useRobotProjectFolders();
	const navigate = useNavigate();
	const mobile = useMobileLayout();
	const inTeam = useSelector(cloudSessionStore) !== null;
	const [confirm, setConfirm] = useState<Confirm>();
	const ref = useRef<HTMLDivElement>(null);
	// The drop goes anywhere on the page, so show the hint even when the list is scrolled out of view
	useEffect(() => {
		if (dragging) {
			ref.current?.scrollIntoView({ block: 'nearest', behavior: reducesMotion() ? 'instant' : 'smooth' });
		}
	}, [dragging]);
	if (folders === undefined) {
		return null;
	}

	return (
		<div ref={ref} data-robot-projects="" {...stylex.props(styles.root)}>
			<SettingsGroup>
				{folders.map((robots) => (
					<ProjectRow
						key={robots[0].cloud ? `cloud:${robots[0].cloud.projectId}` : robots[0].name}
						robots={robots}
						inTeam={inTeam}
						onConfirm={setConfirm}
					/>
				))}
				<ListItem
					startContent={<Icon icon={PlusIcon} size="md" />}
					label="Add a project"
					// A fragment wraps on narrow screens, where a string description is cut off
					description={
						<>
							Select your robot code folder
							{supportsProjectFolders ? '' : ' to save a copy in this browser. Add it again to import changes.'}
						</>
					}
					endContent={
						<Button
							label="Add project"
							isDisabled={cantAddRobotProjects !== undefined}
							tooltip={cantAddRobotProjects}
							onClick={() => void addRobotProject()}
						/>
					}
				/>
				{inTeam && !mobile && (
					<ListItem
						startContent={<Icon icon={CloudIcon} size="md" />}
						label="New Cloud robot"
						// A fragment wraps on narrow screens, where a string description is cut off
						description={
							<>
								Start with device names or a <Code size="inherit">.glb</Code> model
							</>
						}
						endContent={
							<DropdownMenu button={{ label: 'Create robot' }} alignment="end">
								<DropdownMenuItem
									label="Start without model"
									onClick={() => void navigate({ to: '/robot-editor', search: { devices: true, create: true } })}
								/>
								<DropdownMenuItem
									label="Choose model"
									onClick={() =>
										void newCloudRobot(
											(robot) => void navigate({ to: '/robot-editor', search: { robot, cloud: true } }),
										)
									}
								/>
							</DropdownMenu>
						}
					/>
				)}
			</SettingsGroup>
			<ConfirmCloudDialog
				open={confirm !== undefined && 'remove' in confirm}
				onOpenChange={(open) => {
					if (!open) {
						setConfirm(undefined);
					}
				}}
				label="Remove"
				title={`Remove ${confirm && 'remove' in confirm ? confirm.remove.folder : 'the project'} from Cloud?`}
				description="Every member's Studio stops showing its robots, and its models are deleted from your team's storage. Projects added from folders aren't changed."
				failureMessage="Couldn't remove the project from Cloud"
				destructive
				onConfirm={() => (confirm && 'remove' in confirm ? removeFromCloud(confirm.remove) : Promise.resolve())}
			/>
			<ConfirmCloudDialog
				open={confirm !== undefined && 'save' in confirm}
				onOpenChange={(open) => {
					if (!open) {
						setConfirm(undefined);
					}
				}}
				label="Save to folder"
				title="Replace the folder's robots with Cloud's?"
				description="Studio writes the Cloud project's config to the folder, and downloads its models that are missing or different into it. Commit or stash changes you want to keep first."
				failureMessage="Couldn't save to the folder"
				onConfirm={() => (confirm && 'save' in confirm ? saveToFolder(confirm.save, confirm.cloud) : Promise.resolve())}
			/>
			{dragging && (
				<div {...stylex.props(styles.dropZone)}>
					<span {...stylex.props(styles.dropLabel)}>Drop to add robot project</span>
				</div>
			)}
		</div>
	);
}
