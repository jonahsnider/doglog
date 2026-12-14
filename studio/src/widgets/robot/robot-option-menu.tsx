import { Icon } from '@astryxdesign/core/Icon';
import { DropdownMenuItem, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu';
import { useNavigate } from '@tanstack/react-router';
import CloudIcon from 'lucide-react/icons/cloud';
import { useMobileLayout } from '@/lib/mobile-layout';
import { addRobotProject, cantAddRobotProjects, removeRobotProject, useRobotProjects } from '@/three/robot-projects';

/** The robots of the projects the user added and the team's Cloud robots, marked with a cloud */
export function RobotChoices() {
	return (
		<>
			{(useRobotProjects() ?? []).map((project) => (
				<DropdownMenuRadioItem
					key={project.name}
					value={project.name}
					label={project.name}
					endContent={project.cloud && <Icon icon={CloudIcon} label="Cloud robot" size="sm" color="secondary" />}
				/>
			))}
		</>
	);
}

export function RobotCommands({ value, pick }: { value: string; pick: (value: string | undefined) => void }) {
	const picked = useRobotProjects()?.find((project) => project.name === value);
	const added = picked !== undefined;
	const navigate = useNavigate();
	const mobile = useMobileLayout();
	const add = async () => {
		const name = await addRobotProject();
		if (name !== undefined) {
			pick(name);
		}
	};
	return (
		<>
			<DropdownMenuItem
				label="Add project…"
				description={cantAddRobotProjects}
				isDisabled={cantAddRobotProjects !== undefined}
				onClick={() => void add()}
			/>
			{added && !mobile && (
				<DropdownMenuItem
					label="Edit robot…"
					onClick={() => void navigate({ to: '/robot-editor', search: { robot: value } })}
				/>
			)}
			{/* Cloud projects are removed from Cloud in Settings */}
			{added && picked.cloud === undefined && (
				<DropdownMenuItem
					label="Remove project"
					variant="destructive"
					onClick={() => {
						pick(undefined);
						void removeRobotProject(value);
					}}
				/>
			)}
		</>
	);
}
