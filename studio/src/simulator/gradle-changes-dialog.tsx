import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { useSelector } from '@tanstack/react-store';
import { gradleChangesStore, launchSimulator } from '@/simulator/start-simulator';

/** Asks before Start simulator changes a project's `build.gradle`, see the simulator-controls spec */
export function GradleChangesDialog() {
	const request = useSelector(gradleChangesStore);
	if (request === undefined) {
		return null;
	}
	return (
		<AlertDialog
			isOpen
			onOpenChange={(open) => !open && gradleChangesStore.set(undefined)}
			title={`Change ${request.module ?? request.project.name}'s build.gradle?`}
			description={`To control the simulator, Studio will ${request.changes
				.map((change) => change[0]!.toLowerCase() + change.slice(1))
				.join(' and ')}.`}
			actionLabel="Change and start"
			onAction={() => void launchSimulator(request)}
		/>
	);
}
