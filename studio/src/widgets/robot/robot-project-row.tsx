// A robot project's row in Settings, added on the device or one of the team's Cloud projects, and the Cloud actions it
// offers, see the cloud-robot-projects spec
import { Code } from '@astryxdesign/core/Code';
import { Icon } from '@astryxdesign/core/Icon';
import { ListItem } from '@astryxdesign/core/List';
import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import CloudIcon from 'lucide-react/icons/cloud';
import FolderIcon from 'lucide-react/icons/folder';
import { useEffect, useState } from 'react';
import { AppActionMenu, type MenuAction } from '@/components/app-context-menu';
import { downloadFile } from '@/lib/download-file';
import { useMobileLayout } from '@/lib/mobile-layout';
import { runningSimulatorStore, startSimulator } from '@/simulator/start-simulator';
import { type CloudProject, cloudProjectsStore } from '@/three/cloud-robots';
import { folderName, type ProjectFolder, removeRobotProject, type RobotProject } from '@/three/robot-projects';
import { shareWithTeam } from '@/widgets/robot/cloud-project-actions';

async function checkDiffers(project: RobotProject, cloud: CloudProject): Promise<boolean> {
	const { differsFromCloud } = await import('@/cloud/cloud-robot-folders');
	return differsFromCloud(project, cloud);
}

/**
 * Whether an added project differs from its Cloud copy, checked again when the window is focused, `undefined` while
 * it's checked or without a Cloud copy
 */
function useDiffersFromCloud(project: RobotProject, cloud: CloudProject | undefined): boolean | undefined {
	const [result, setResult] = useState<{ project: RobotProject; cloud: CloudProject; differs: boolean }>();
	useEffect(() => {
		if (cloud === undefined) {
			return undefined;
		}
		let cancelled = false;
		const check = () => {
			void checkDiffers(project, cloud)
				.then((differs) => {
					if (!cancelled) {
						setResult({ project, cloud, differs });
					}
					return undefined;
				})
				.catch(() => {
					// Checked again on focus, ex. after the web app is allowed to read the folder again
				});
		};
		check();
		window.addEventListener('focus', check);
		return () => {
			cancelled = true;
			window.removeEventListener('focus', check);
		};
	}, [project, cloud]);
	return result?.project === project && result.cloud === cloud ? result.differs : undefined;
}

function downloadConfigAction(files: Map<string, ArrayBuffer>) {
	const file = ['doglog.jsonc', 'doglog.json', 'config.json'].find((name) => files.has(name))!;
	return {
		label: `Download ${file}`,
		displayLabel: (
			<>
				Download <Code size="inherit">{file}</Code>
			</>
		),
		onSelect: () => downloadFile(new Blob([files.get(file)!]), file),
	};
}

export type Confirm = { remove: CloudProject } | { save: RobotProject; cloud: CloudProject };

function projectActions(
	first: RobotProject,
	simulatorRunning: boolean,
	inTeam: boolean,
	copy: CloudProject | undefined,
	differs: boolean | undefined,
	onConfirm: (confirm: Confirm) => void,
) {
	const actions: MenuAction[] = [];
	const { path, cloud } = first;
	if (STUDIO_DESKTOP && path !== undefined) {
		actions.push({
			label: 'Start simulator',
			disabled: simulatorRunning,
			onSelect: () => void startSimulator({ path, name: folderName(first) }),
		});
	}
	if (!cloud && inTeam && copy === undefined) {
		actions.push({ label: 'Share with team', onSelect: () => shareWithTeam(first, false) });
	}
	if (copy !== undefined && differs === true) {
		actions.push({ label: 'Upload to Cloud', onSelect: () => shareWithTeam(first, true) });
		if (!first.copy) {
			actions.push({ label: 'Save to folder…', onSelect: () => onConfirm({ save: first, cloud: copy }) });
		}
	}
	if (first.copy) {
		actions.push(downloadConfigAction(first.copy.files));
	}
	return actions;
}

export function ProjectRow({
	robots,
	inTeam,
	onConfirm,
}: {
	robots: ProjectFolder;
	inTeam: boolean;
	onConfirm: (confirm: Confirm) => void;
}) {
	const navigate = useNavigate();
	const mobile = useMobileLayout();
	const cloudProjects = useSelector(cloudProjectsStore)?.projects;
	const simulatorRunning = useSelector(runningSimulatorStore) !== undefined;
	const [first] = robots;
	const name = folderName(first);
	const { cloud } = first;
	// An added project shares to, or updates, the Cloud project with any of its robots
	const copy = cloud
		? undefined
		: cloudProjects?.find((project) => robots.some((robot) => project.robots.includes(robot.name)));
	const differs = useDiffersFromCloud(first, inTeam ? copy : undefined);
	const ProjectIcon = cloud ? CloudIcon : FolderIcon;
	const actions = projectActions(first, simulatorRunning, inTeam, copy, differs, onConfirm);
	const robotNames = robots.map((robot) => robot.name).join(', ');
	return (
		<ListItem
			startContent={<Icon icon={ProjectIcon} label={cloud ? 'Cloud project' : undefined} size="md" />}
			label={name}
			description={
				<>
					{robotNames}
					{first.copy && ' (browser copy)'}
					{differs === true && ' (differs from Cloud)'}
				</>
			}
			endContent={
				<AppActionMenu
					label="Project options"
					// A shared project's Cloud row has its folder's name
					accessibleLabel={cloud ? `${name} Cloud project options` : `${name} options`}
					items={() => [
						...(mobile
							? []
							: [
									{
										label: 'Edit robots',
										onSelect: () =>
											void navigate({
												to: '/robot-editor',
												search: { robot: first.name, cloud: cloud ? true : undefined },
											}),
									},
								]),
						...actions,
						...(mobile && actions.length === 0 ? [] : ['separator' as const]),
						cloud
							? { label: 'Remove from Cloud', destructive: true, onSelect: () => onConfirm({ remove: cloud }) }
							: {
									label: 'Remove project',
									destructive: true,
									onSelect: () => void removeRobotProject(first.name),
								},
					]}
				/>
			}
		/>
	);
}
