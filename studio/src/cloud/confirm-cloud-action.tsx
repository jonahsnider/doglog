import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button, type ButtonVariant } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { ConvexError } from 'convex/values';
import { type ReactNode, useState } from 'react';
import { toastManager } from '@/components/toast';

type ConfirmCloudDialogProps = {
	label: string;
	title: string;
	description: string;
	failureMessage: string;
	destructive?: boolean;
	onConfirm: () => Promise<unknown>;
};

/**
 * Asks before running a Cloud action, and stays open with an error toast if the action fails. `children` adds choices
 * below the description.
 */
export function ConfirmCloudDialog({
	open,
	onOpenChange,
	label,
	title,
	description,
	failureMessage,
	destructive = false,
	onConfirm,
	children,
}: ConfirmCloudDialogProps & { open: boolean; onOpenChange: (open: boolean) => void; children?: ReactNode }) {
	const [pending, setPending] = useState(false);

	async function confirm() {
		setPending(true);
		try {
			await onConfirm();
			onOpenChange(false);
		} catch (error) {
			toastManager.add({
				type: 'error',
				title: error instanceof ConvexError && typeof error.data === 'string' ? error.data : failureMessage,
			});
		}
		setPending(false);
	}

	const changeOpen = (next: boolean) => {
		if (!pending) {
			onOpenChange(next);
		}
	};

	// Alert dialogs only have text, so choices need a dialog laid out like one
	if (children !== undefined) {
		return (
			<Dialog isOpen={open} onOpenChange={changeOpen} purpose="form" width={440}>
				<Layout
					height="auto"
					padding={4}
					header={<DialogHeader title={title} subtitle={description} onOpenChange={changeOpen} hasDivider={false} />}
					content={<LayoutContent>{children}</LayoutContent>}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								<Button label="Cancel" variant="ghost" isDisabled={pending} onClick={() => changeOpen(false)} />
								<Button
									label={label}
									variant={destructive ? 'destructive' : 'primary'}
									isLoading={pending}
									onClick={() => void confirm()}
								/>
							</HStack>
						</LayoutFooter>
					}
				/>
			</Dialog>
		);
	}

	return (
		<AlertDialog
			isOpen={open}
			onOpenChange={changeOpen}
			title={title}
			description={description}
			actionLabel={label}
			actionVariant={destructive ? 'destructive' : 'primary'}
			isActionLoading={pending}
			onAction={() => void confirm()}
		/>
	);
}

/** A button that opens a `ConfirmCloudDialog` */
export function ConfirmCloudAction({
	triggerLabel,
	disabledReason,
	variant,
	...dialog
}: ConfirmCloudDialogProps & {
	triggerLabel?: string;
	/** The trigger button's style */
	variant?: ButtonVariant;
	disabledReason?: string | undefined;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				label={triggerLabel ?? dialog.label}
				variant={variant}
				isDisabled={disabledReason !== undefined}
				tooltip={disabledReason}
				onClick={() => setOpen(true)}
			>
				{dialog.label}
			</Button>
			<ConfirmCloudDialog {...dialog} open={open && disabledReason === undefined} onOpenChange={setOpen} />
		</>
	);
}
