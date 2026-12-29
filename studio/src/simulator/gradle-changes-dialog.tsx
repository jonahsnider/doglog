import { Code } from '@astryxdesign/core/Code';
import { AnimatePresence } from 'motion/react';
import { AlertDialog } from '@/components/dialog';
import { useSelector } from '@tanstack/react-store';
import { gradleChangesStore, launchSimulator } from '@/simulator/start-simulator';

/** Asks before Start simulator changes a project's `build.gradle`, see the simulator-controls spec */
export function GradleChangesDialog() {
	const request = useSelector(gradleChangesStore);
	return <AnimatePresence>{request && <RequestDialog request={request} />}</AnimatePresence>;
}

function RequestDialog({ request }: { request: NonNullable<ReturnType<typeof gradleChangesStore.get>> }) {
	return (
		<AlertDialog
			isOpen
			onOpenChange={(open) => !open && gradleChangesStore.set(undefined)}
			title={
				<>
					Change {request.module ?? request.project.name}
					{"'s "}
					<Code size="inherit">build.gradle</Code>?
				</>
			}
			description={`To control the simulator, Studio will ${request.changes
				.map((change) => change[0]!.toLowerCase() + change.slice(1))
				.join(' and ')}.`}
			actionLabel="Change and start"
			onAction={() => void launchSimulator(request)}
		/>
	);
}
