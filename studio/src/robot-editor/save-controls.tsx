// The Robot editor's Save button, and asking before leaving it with unsaved changes
import { Code } from '@astryxdesign/core/Code';
import { AlertDialog } from '@/components/dialog';
import { Button } from '@astryxdesign/core/Button';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import { useHotkey } from '@tanstack/react-hotkeys';
import { useBlocker } from '@tanstack/react-router';
import { useSelector } from '@tanstack/react-store';
import { useState } from 'react';
import { downloadFile } from '@/lib/download-file';
import { shortcuts } from '@/commands/shortcuts';
import { TextMorph } from '@/components/text-morph';
import { TooltipLabel } from '@/components/tooltip-label';
import { toastManager } from '@/components/toast';
import { invalidDevices, hasUnsavedChanges, saveEditor, sessionAtom } from '@/robot-editor/editor-state';

/** Ask before leaving with unsaved changes, see "Save" in the spec */
export function LeaveDialog() {
	const blocker = useBlocker({
		// The editor keeps its URL on the edited robot
		shouldBlockFn: ({ next }) => next.pathname !== '/robot-editor' && hasUnsavedChanges(sessionAtom.get()),
		enableBeforeUnload: () => hasUnsavedChanges(sessionAtom.get()),
		withResolver: true,
	});
	return (
		<AlertDialog
			isOpen={blocker.status === 'blocked'}
			onOpenChange={(open) => !open && blocker.reset?.()}
			title="Discard unsaved changes?"
			description="The robot's changes since you last saved will be lost."
			actionLabel="Discard"
			onAction={() => blocker.proceed?.()}
		/>
	);
}

export function SaveButton({ unsaved }: { unsaved: boolean }) {
	const cloud = useSelector(sessionAtom, (session) => session?.project.cloud !== undefined);
	const invalid = useSelector(sessionAtom, invalidDevices);
	const [replacing, setReplacing] = useState(false);
	const [saving, setSaving] = useState(false);
	const save = async (replace: boolean) => {
		setSaving(true);
		try {
			if (await saveEditor(replace)) {
				setReplacing(false);
				const session = sessionAtom.get();
				if (session?.project.copy) {
					const { file, text } = session;
					toastManager.add({
						type: 'success',
						title: 'Saved in this browser',
						description: 'Download the config to update your robot code folder.',
						actionProps: { children: 'Download', onClick: () => downloadFile(new Blob([text]), file) },
					});
				}
			} else {
				setReplacing(true);
			}
		} catch (error) {
			toastManager.add({
				type: 'error',
				title: "Couldn't save the robot",
				description: error instanceof Error ? error.message : String(error),
			});
		}
		setSaving(false);
	};
	useHotkey(shortcuts.save, () => {
		// Commits a field being typed in first, see `CommitTextInput`
		if (document.activeElement instanceof HTMLElement) {
			document.activeElement.blur();
		}
		if (!invalidDevices(sessionAtom.get()) && !saving && hasUnsavedChanges(sessionAtom.get())) {
			void save(false);
		}
	});
	return (
		<>
			<Tooltip
				content={
					invalid ? 'Fix errors in Devices before saving' : <TooltipLabel label="Save" shortcut={shortcuts.save} />
				}
			>
				<Button
					label={unsaved ? 'Save' : 'Saved'}
					variant="primary"
					size="sm"
					isDisabled={!unsaved || invalid}
					isLoading={saving}
					onClick={() => void save(false)}
				>
					<TextMorph as="span" byLetter>
						{unsaved ? 'Save' : 'Saved'}
					</TextMorph>
				</Button>
			</Tooltip>
			<AlertDialog
				isOpen={replacing}
				onOpenChange={setReplacing}
				title="The config changed"
				description={
					cloud ? (
						"Someone saved this Cloud project since it was opened. Saving replaces the robots you edited, keeping other changes where they don't overlap."
					) : (
						<>
							<Code size="inherit">doglog.jsonc</Code> was changed outside the editor since it was opened. Saving
							replaces the robots you edited, keeping other changes where they don&apos;t overlap.
						</>
					)
				}
				actionLabel="Save anyway"
				isActionLoading={saving}
				onAction={() => void save(true)}
			/>
		</>
	);
}
