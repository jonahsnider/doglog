import { Button } from '@astryxdesign/core/Button';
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
import FolderIcon from 'lucide-react/icons/folder';
import PlusIcon from 'lucide-react/icons/plus';
import { useEffect, useRef } from 'react';
import { AppActionMenu } from '@/components/app-context-menu';
import { SettingsGroup } from '@/components/settings-group';
import { useMobileLayout } from '@/lib/mobile-layout';
import { reducesMotion } from '@/lib/motion';
import {
	addRobotProject,
	cantAddRobotProjects,
	folderName,
	removeRobotProject,
	useRobotProjectFolders,
} from '@/three/robot-projects';

const iconSize = 20;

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
 * The robot projects the user added, to add and remove them without a robot widget. Shows that dropping adds a project
 * while `dragging`, see `useRobotProjectDrop()`.
 */
export function RobotProjectsSetting({ dragging }: { dragging: boolean }) {
	const folders = useRobotProjectFolders();
	const navigate = useNavigate();
	const mobile = useMobileLayout();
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
		<div ref={ref} {...stylex.props(styles.root)}>
			<SettingsGroup>
				{folders.map((robots) => {
					const [first] = robots;
					const name = folderName(first);
					return (
						<ListItem
							key={first.name}
							startContent={<FolderIcon aria-hidden="true" size={iconSize} />}
							label={name}
							// A fragment wraps on narrow screens, where a string description is cut off
							description={<>{robots.map((robot) => robot.name).join(', ')}</>}
							endContent={
								<AppActionMenu
									label="Project options"
									accessibleLabel={`${name} options`}
									items={() => [
										...(mobile
											? []
											: [
													{
														label: 'Edit robots',
														onSelect: () => void navigate({ to: '/robot-editor', search: { robot: first.name } }),
													},
													'separator' as const,
												]),
										{ label: 'Remove project', destructive: true, onSelect: () => void removeRobotProject(first.name) },
									]}
								/>
							}
						/>
					);
				})}
				<ListItem
					startContent={<PlusIcon aria-hidden="true" size={iconSize} />}
					label="Add a project"
					// A fragment wraps on narrow screens, where a string description is cut off
					description={<>Choose or drop your robot project&apos;s folder, like your robot code</>}
					endContent={
						<Button
							label="Add project"
							isDisabled={cantAddRobotProjects !== undefined}
							tooltip={cantAddRobotProjects}
							onClick={() => void addRobotProject()}
						/>
					}
				/>
			</SettingsGroup>
			{dragging && (
				<div {...stylex.props(styles.dropZone)}>
					<span {...stylex.props(styles.dropLabel)}>Drop to add robot project</span>
				</div>
			)}
		</div>
	);
}
