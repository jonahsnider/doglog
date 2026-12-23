// oxlint-disable-next-line no-restricted-imports -- This component adds the shared exit to the underlying alert.
import { AlertDialog as Alert } from '@astryxdesign/core/AlertDialog';
// oxlint-disable-next-line no-restricted-imports -- This component adds the shared exit to the underlying dialog.
import { Dialog as Modal } from '@astryxdesign/core/Dialog';
import { AnimatePresence } from 'motion/react';
import type { ComponentPropsWithoutRef } from 'react';
import { useDialogExit } from './use-dialog-exit';
export { DialogHeader } from '@astryxdesign/core/Dialog';

function ModalSurface(props: ComponentPropsWithoutRef<typeof Modal>) {
	const ref = useDialogExit();
	return <Modal {...props} ref={ref} />;
}

function AlertSurface(props: ComponentPropsWithoutRef<typeof Alert>) {
	const ref = useDialogExit();
	return <Alert {...props} ref={ref} />;
}

export function Dialog(props: ComponentPropsWithoutRef<typeof Modal>) {
	return <AnimatePresence propagate>{props.isOpen && <ModalSurface {...props} />}</AnimatePresence>;
}

export function AlertDialog(props: ComponentPropsWithoutRef<typeof Alert>) {
	return <AnimatePresence propagate>{props.isOpen && <AlertSurface {...props} />}</AnimatePresence>;
}
