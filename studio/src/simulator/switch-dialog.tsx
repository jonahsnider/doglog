import { useSelector } from '@tanstack/react-store';
import { switchRequestStore } from './watch-session';
import { AlertDialog } from '@/components/dialog';

export function SimulatorSwitchDialog() {
	const request = useSelector(switchRequestStore);
	function finish(replace: boolean) {
		switchRequestStore.set(undefined);
		request?.resolve(replace);
	}
	return (
		<AlertDialog
			isOpen={request !== undefined}
			onOpenChange={(open) => !open && finish(false)}
			title="Switch to the simulator?"
			description="Switching clears the current live recording. Export it first to keep it."
			actionLabel="Switch"
			actionVariant="destructive"
			onAction={() => finish(true)}
		/>
	);
}
