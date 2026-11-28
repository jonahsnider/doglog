import { createFileRoute } from '@tanstack/react-router';
import BoxIcon from 'lucide-react/icons/box';
import MonitorIcon from 'lucide-react/icons/monitor';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { useMobileLayout } from '@/lib/mobile-layout';
import { RobotEditor } from '@/robot-editor/robot-editor';
import { useSelector } from '@tanstack/react-store';
import { useState } from 'react';
import { sessionAtom } from '@/robot-editor/editor-state';
import { type RobotProject, useRobotProject } from '@/three/robot-projects';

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
	// The project it opened, kept while its robots are edited, renamed, deleted, and saved, which reloads the project's
	// robots. Only going to another project's robot opens it again, the URL names a deleted robot until the editor
	// replaces it.
	const [kept, setKept] = useState<RobotProject>();
	const [shown, setShown] = useState(robot);
	const editing = useSelector(
		sessionAtom,
		(session) => session?.draft.some(({ json }) => json.name === robot) === true,
	);
	if (robot !== shown) {
		setShown(robot);
	}
	if (project && project !== kept && (kept === undefined || (robot !== shown && !editing))) {
		setKept(project);
	}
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
	if (kept !== undefined) {
		return <RobotEditor key={kept.name} project={kept} />;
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
	return null;
}
