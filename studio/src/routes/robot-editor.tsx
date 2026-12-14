import { DeviceProject } from '@/robot-editor/device-project';
import { createFileRoute } from '@tanstack/react-router';
import BoxIcon from 'lucide-react/icons/box';
import MonitorIcon from 'lucide-react/icons/monitor';
import { BackToDashboards, PageEmptyState } from '@/components/page-empty-state';
import { useMobileLayout } from '@/lib/mobile-layout';
import { RobotEditor } from '@/robot-editor/robot-editor';
import { useSelector } from '@tanstack/react-store';
import { useState } from 'react';
import { sessionAtom } from '@/robot-editor/editor-state';
import { cloudDraftStore } from '@/three/cloud-robots';
import { type RobotProject, useRobotProject } from '@/three/robot-projects';

export const Route = createFileRoute('/robot-editor')({
	// `cloud` opens the team's Cloud project with the robot, even when an added project has one with its name
	validateSearch: (
		search: Record<string, unknown>,
	): { robot?: string; cloud?: true; devices?: boolean; target?: string; create?: true } => ({
		devices: typeof search['devices'] === 'boolean' ? search['devices'] : undefined,
		target: typeof search['target'] === 'string' ? search['target'] : undefined,
		create: search['create'] === true ? true : undefined,
		robot: typeof search['robot'] === 'string' ? search['robot'] : undefined,
		cloud: search['cloud'] === true ? true : undefined,
	}),
	component: RobotEditorRoute,
});

function RobotEditorRoute() {
	const { robot = '', cloud = false, devices, target, create } = Route.useSearch();
	const mobile = useMobileLayout();
	const saved = useRobotProject(robot, cloud);
	// A Cloud robot set up from a model isn't in Cloud until it's saved
	const draft = useSelector(cloudDraftStore);
	const project: RobotProject | null | undefined =
		cloud && draft?.name === robot ? { name: draft.name, cloud: draft.project } : saved;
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
	if (!robot && devices === true) {
		return <DeviceProject target={target} create={Boolean(create)} />;
	}
	if (kept !== undefined) {
		return <RobotEditor key={kept.name} project={kept} devices={devices} target={target} />;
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
