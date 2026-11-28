import { createFileRoute } from '@tanstack/react-router';
import BoxIcon from 'lucide-react/icons/box';
import MonitorIcon from 'lucide-react/icons/monitor';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { useMobileLayout } from '@/lib/mobile-layout';
import { RobotEditor } from '@/robot-editor/robot-editor';
import { useRobotProject } from '@/three/robot-projects';

export const Route = createFileRoute('/robot-editor')({
	validateSearch: (search: Record<string, unknown>): { robot?: string } => ({
		robot: typeof search['robot'] === 'string' ? search['robot'] : undefined,
	}),
	component: RobotEditorRoute,
});

function RobotEditorRoute() {
	const { robot = '' } = Route.useSearch();
	const mobile = useMobileLayout();
	const project = useRobotProject(robot);
	if (mobile) {
		return (
			<PageEmptyState
				icon={<MonitorIcon />}
				title="Use a bigger window"
				description="The Robot editor needs room for the model, its nodes, and the inspector."
				actions={<BackToDashboards />}
			/>
		);
	}
	if (project === null) {
		return (
			<PageEmptyState
				icon={<BoxIcon />}
				title="No such robot"
				description={`${robot === '' ? 'No robot was picked' : `${robot} isn't in a project you added`}. Add its project in Settings to edit it.`}
				actions={<BackToDashboards />}
			/>
		);
	}
	return project === undefined ? null : <RobotEditor key={project.name} project={project} />;
}
