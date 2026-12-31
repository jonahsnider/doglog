import { Code } from '@astryxdesign/core/Code';
import { AnimatePresence } from 'motion/react';
import { AlertDialog } from '@/components/dialog';
import { useSelector } from '@tanstack/react-store';
import { useState } from 'react';
import { installExtension, useExtensions } from './manager';
import { attempt, dismiss, queue, type Confirmation } from './confirmation';

export function ExtensionConfirmation() {
	const request = useSelector(queue, (items) => items[0]);
	return <AnimatePresence>{request && <RequestDialog request={request} />}</AnimatePresence>;
}

function RequestDialog({ request }: { request: ReturnType<typeof queue.get>[number] }) {
	const extensions = useExtensions();
	const [pending, setPending] = useState(false);

	let confirmation: Confirmation;
	if ('bytes' in request) {
		const {
			bytes,
			manifest: { name, id, version },
		} = request;
		const previous = extensions.find((item) => item.source === 'local' && item.manifest.id === id);
		confirmation = {
			title: previous
				? `Replace ${previous.manifest.name} ${previous.manifest.version} with ${name} ${version}?`
				: `Install ${name} ${version}?`,
			description: previous ? (
				<>
					This replaces the copy of <Code size="inherit">{id}</Code> on this device. If the new version causes problems,
					you can reinstall the previous <Code size="inherit">.doglogx</Code> file.
				</>
			) : (
				<>
					Studio will install <Code size="inherit">{id}</Code> on this device.
				</>
			),
			label: previous ? 'Replace' : 'Install',
			run: () => installExtension(bytes, Boolean(previous)),
		};
	} else {
		confirmation = request;
	}
	return (
		<AlertDialog
			isOpen
			onOpenChange={(next) => {
				if (!pending && !next) {
					dismiss();
				}
			}}
			title={confirmation.title}
			description={confirmation.description}
			actionLabel={confirmation.label}
			actionVariant={confirmation.destructive === true ? 'destructive' : 'primary'}
			isActionLoading={pending}
			onAction={() => {
				setPending(true);
				void attempt(confirmation.run).finally(() => {
					setPending(false);
					dismiss();
				});
			}}
		/>
	);
}
