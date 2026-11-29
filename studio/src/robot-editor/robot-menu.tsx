// The Robot editor's robot actions: adding a robot from one of the project's models, and deleting one
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { type SubmitEvent, useState } from 'react';
import { AppActionMenu } from '@/components/app-context-menu';
import { addRobot, deleteRobot, editedRobot, sessionAtom } from '@/robot-editor/editor-state';

function NewRobotDialog({ models, onClose }: { models: readonly string[] | undefined; onClose: () => void }) {
	const names = useSelector(sessionAtom, (session) => session?.draft.map(({ json }) => json.name) ?? []);
	const [name, setName] = useState('');
	const [model, setModel] = useState<string>();
	const picked = model ?? models?.[0];
	let nameError: string | undefined;
	if (names.includes(name.trim())) {
		nameError = 'Another robot has this name';
	}
	const submit = (event: SubmitEvent) => {
		event.preventDefault();
		if (picked !== undefined && name.trim() !== '' && nameError === undefined) {
			addRobot(name.trim(), picked);
			onClose();
		}
	};
	return (
		<Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={440}>
			<form onSubmit={submit}>
				<Layout
					height="auto"
					header={<DialogHeader title="New robot" onOpenChange={(open) => !open && onClose()} />}
					content={
						<LayoutContent>
							<VStack gap={4}>
								<TextInput
									label="Name"
									hasAutoFocus
									width="100%"
									value={name}
									placeholder="581 2026 Practice"
									status={nameError === undefined ? undefined : { type: 'error', message: nameError }}
									onChange={setName}
								/>
								<Selector
									label="Model"
									description="A glTF binary model in the project's folder"
									hasSearch
									isDisabled={models === undefined || models.length === 0}
									placeholder={models?.length === 0 ? "The folder doesn't have any .glb models" : 'Finding models…'}
									value={picked}
									options={[...(models ?? [])]}
									onChange={(value) => setModel(value ?? undefined)}
								/>
							</VStack>
						</LayoutContent>
					}
					footer={
						<LayoutFooter>
							<HStack gap={2} hAlign="end">
								<Button label="Cancel" variant="ghost" onClick={onClose} />
								<Button
									type="submit"
									label="Add robot"
									variant="primary"
									isDisabled={picked === undefined || name.trim() === '' || nameError !== undefined}
								/>
							</HStack>
						</LayoutFooter>
					}
				/>
			</form>
		</Dialog>
	);
}

/** The robot actions, `models` are the project's `.glb` models, `undefined` while they're listed */
export function RobotMenu({ models }: { models: readonly string[] | undefined }) {
	const session = useSelector(sessionAtom);
	const [dialog, setDialog] = useState<'new' | 'delete'>();
	if (!session) {
		return null;
	}
	const robot = editedRobot(session);
	return (
		<>
			<AppActionMenu
				label="Robot actions"
				items={() => [
					{ label: 'New robot…', onSelect: () => setDialog('new') },
					{
						label: 'Delete robot…',
						disabled: session.draft.length === 1,
						description: session.draft.length === 1 ? 'A project needs at least one robot' : undefined,
						onSelect: () => setDialog('delete'),
					},
				]}
			/>
			{dialog === 'new' && <NewRobotDialog models={models} onClose={() => setDialog(undefined)} />}
			<AlertDialog
				isOpen={dialog === 'delete'}
				onOpenChange={(open) => !open && setDialog(undefined)}
				title={`Delete ${robot.json.name}?`}
				description="It's removed from doglog.jsonc when you save. Its model stays in the folder."
				actionLabel="Delete robot"
				onAction={() => {
					deleteRobot();
					setDialog(undefined);
				}}
			/>
		</>
	);
}
