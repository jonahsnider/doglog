import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { VStack } from '@astryxdesign/core/Layout';
import { useNavigate } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import BoxIcon from 'lucide-react/icons/box';
import { useState } from 'react';
import { PageEmptyState } from '@/components/page-empty-state';
import { cloudSessionStore } from '@/cloud/session';
import { createCloudDraft } from '@/three/cloud-robots';
import { addRobotProject, cantAddRobotProjects, getLastRobot, useRobotProjects } from '@/three/robot-projects';

export function DeviceProject({ target, create }: { target: string | undefined; create: boolean }) {
	const projects = useRobotProjects();
	const inTeam = useSelector(cloudSessionStore) !== null;
	const [name, setName] = useState('');
	const navigate = useNavigate();
	function open(robot: string | undefined, cloud?: true) {
		if (robot !== undefined) {
			void navigate({ to: '/robot-editor', search: { robot, cloud, devices: true, target }, replace: true });
		}
	}
	if (!projects) {
		return null;
	}
	const choose = projects.length > 0 && !create;
	return (
		<PageEmptyState
			icon={<BoxIcon />}
			title={create ? 'New Cloud robot' : choose ? 'Choose a robot' : 'Add a robot project'}
			description="Device names are saved in the robot’s configuration."
			actions={
				<VStack gap={3}>
					{choose ? (
						<Selector
							label="Robot"
							placeholder="Choose a robot"
							options={projects.map((project) => project.name)}
							onChange={(value) => open(value ?? undefined)}
						/>
					) : (
						<>
							{!create && (
								<Button
									label="Add local project…"
									tooltip={cantAddRobotProjects}
									isDisabled={Boolean(cantAddRobotProjects)}
									onClick={() => void addRobotProject(() => open(getLastRobot()))}
								/>
							)}
							{inTeam && (
								<>
									<TextInput label="Cloud robot name" value={name} onChange={setName} placeholder="581 2026" />
									<Button
										label="Create Cloud robot"
										variant="primary"
										isDisabled={!name.trim()}
										onClick={() => void createCloudDraft(name.trim()).then((draft) => open(draft.name, true))}
									/>
								</>
							)}
						</>
					)}
				</VStack>
			}
		/>
	);
}
