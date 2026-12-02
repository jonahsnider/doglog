// The Robot editor's robot actions: adding and deleting robots, and exporting a smaller copy of a model
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { type SubmitEvent, useState } from 'react';
import { compressRobotModel } from '@/robot-editor/compress-model';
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
export function RobotMenu({
	models,
	onModelSaved,
}: {
	models: readonly string[] | undefined;
	onModelSaved: () => void;
}) {
	const session = useSelector(sessionAtom);
	const [dialog, setDialog] = useState<'new' | 'delete'>();
	const [compressing, setCompressing] = useState(false);
	if (!session) {
		return null;
	}
	const robot = editedRobot(session);
	const model = robot.json.model;
	const compress = async () => {
		if (model === undefined || compressing) {
			return;
		}
		setCompressing(true);
		const saved = await compressRobotModel(session.project, model);
		setCompressing(false);
		if (saved) {
			onModelSaved();
		}
	};
	return (
		<>
			<MoreMenu
				label="Robot actions"
				size="sm"
				alignment="end"
				items={[
					{ label: 'New robot…', onClick: () => setDialog('new') },
					{
						label: STUDIO_DESKTOP ? 'Compress model…' : 'Compress model',
						isDisabled: model === undefined || compressing,
						description: compressing
							? 'Compression in progress'
							: model === undefined
								? 'This robot has no model'
								: STUDIO_DESKTOP
									? 'Save a smaller copy without changing the robot'
									: 'Download a smaller copy without changing the robot',
						onClick: () => void compress(),
					},
					{
						label: 'Delete robot…',
						isDisabled: session.draft.length === 1,
						description: session.draft.length === 1 ? 'A project needs at least one robot' : undefined,
						onClick: () => setDialog('delete'),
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
