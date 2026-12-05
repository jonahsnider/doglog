import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { useSelector } from '@tanstack/react-store';
import { closeRequestStore } from '@/dashboards/close-dashboards';
import { deleteDashboards } from '@/dashboards/dashboards';

function close(): void {
	closeRequestStore.set((state) => ({ ...state, open: false }));
}

/** Asks before closing shared dashboards for everyone, see `closeDashboards()` */
export function CloseDashboardsDialog() {
	const { open, request } = useSelector(closeRequestStore);
	if (!request) {
		return null;
	}
	return (
		<AlertDialog
			isOpen={open}
			onOpenChange={(next) => !next && close()}
			title={request.title}
			description={request.description}
			actionLabel={request.actionLabel}
			actionVariant="destructive"
			onAction={() => {
				close();
				deleteDashboards(request.ids);
			}}
		/>
	);
}
