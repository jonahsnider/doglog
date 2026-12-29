import { AnimatePresence } from 'motion/react';
// The Robot editor's robot actions: adding and deleting robots, exporting a smaller copy of a model, and a Cloud robot's
// models
import { Code } from '@astryxdesign/core/Code';
import { Button } from '@astryxdesign/core/Button';
import { AlertDialog, Dialog, DialogHeader } from '@/components/dialog';
import { HStack, Layout, LayoutContent, LayoutFooter, VStack } from '@astryxdesign/core/Layout';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { useSelector } from '@tanstack/react-store';
import { type SubmitEvent, useState } from 'react';
import { compressRobotModel } from '@/robot-editor/compress-model';
import { uploadModel } from '@/robot-editor/cloud-model-actions';
import { RemoveModelDialog } from '@/robot-editor/cloud-models';
import { addRobot, deleteRobot, editedRobot, sessionAtom } from '@/robot-editor/editor-state';
import { cantReachModels, latestCloudProject } from '@/three/cloud-robots';

/** Uploading and removing a Cloud robot's models, `unreachable` says why the team's storage can't be reached */
function cloudModelItems(unreachable: string | undefined, onModelSaved: () => void, remove: () => void) {
	return [
		{
			label: 'Upload model…',
			isDisabled: unreachable !== undefined,
			description: unreachable ?? (
				<>
					Add a <Code size="inherit">.glb</Code> model from this device to the project
				</>
			),
			onClick: () => void uploadModel(onModelSaved),
		},
		{ label: 'Remove model…', isDisabled: unreachable !== undefined, description: unreachable, onClick: remove },
	];
}

/** What Compress model says it does, or why it can't */
function compressDescription(
	compressing: boolean,
	model: string | undefined,
	cloud: boolean,
	unreachable: string | undefined,
): string {
	if (compressing) {
		return 'Compression in progress';
	}
	if (model === undefined) {
		return 'This robot has no model';
	}
	if (cloud) {
		return unreachable ?? "Replace it in your team's storage with a smaller copy";
	}
	return STUDIO_DESKTOP
		? 'Save a smaller copy without changing the robot'
		: 'Download a smaller copy without changing the robot';
}

function NewRobotDialog({ models, onClose }: { models: readonly string[] | undefined; onClose: () => void }) {
	const names = useSelector(sessionAtom, (session) => session?.draft.map(({ json }) => json.name) ?? []);
	const cloud = useSelector(sessionAtom, (session) => session?.project.cloud !== undefined);
	const [name, setName] = useState('');
	const [model, setModel] = useState<string>();
	let nameError: string | undefined;
	if (names.includes(name.trim())) {
		nameError = 'Another robot has this name';
	}
	const submit = (event: SubmitEvent) => {
		event.preventDefault();
		if (name.trim() !== '' && nameError === undefined) {
			addRobot(name.trim(), model);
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
									description={
										cloud ? 'A glTF binary model in the Cloud project' : "A glTF binary model in the project's folder"
									}
									hasSearch
									isDisabled={models === undefined || models.length === 0}
									placeholder={
										models?.length === 0 ? "The folder doesn't have any glTF binary models" : 'Finding models…'
									}
									value={model ?? ''}
									options={[
										{ label: 'No model', value: '' },
										...(models ?? []).map((value) => ({ label: value, value })),
									]}
									onChange={(value) => setModel(value || undefined)}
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
									isDisabled={name.trim() === '' || nameError !== undefined}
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
	const [dialog, setDialog] = useState<'new' | 'delete' | 'compress' | 'remove-model'>();
	const [compressing, setCompressing] = useState(false);
	if (!session) {
		return null;
	}
	const robot = editedRobot(session);
	const model = robot.json.model;
	const { cloud } = session.project;
	// A draft's models are uploaded when it's saved
	const unreachable = cloud && latestCloudProject(cloud).revision > 0 ? cantReachModels() : undefined;
	const used = new Set(
		[...session.saved, ...session.draft].flatMap(({ json }) => (json.model === undefined ? [] : [json.model])),
	);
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
					...(cloud ? cloudModelItems(unreachable, onModelSaved, () => setDialog('remove-model')) : []),
					{
						label: STUDIO_DESKTOP || cloud ? 'Compress model…' : 'Compress model',
						isDisabled: model === undefined || compressing || unreachable !== undefined,
						description: compressDescription(compressing, model, cloud !== undefined, unreachable),
						// A Cloud robot's model is replaced, so it asks first
						onClick: () => (cloud ? setDialog('compress') : void compress()),
					},
					{
						label: 'Delete robot…',
						isDisabled: session.draft.length === 1,
						description: session.draft.length === 1 ? 'A project needs at least one robot' : undefined,
						onClick: () => setDialog('delete'),
					},
				]}
			/>
			<AnimatePresence>
				{dialog === 'new' && <NewRobotDialog models={models} onClose={() => setDialog(undefined)} />}
				{dialog === 'remove-model' && (
					<RemoveModelDialog
						models={(models ?? []).filter((file) => !used.has(file))}
						onClose={() => setDialog(undefined)}
						onRemoved={onModelSaved}
					/>
				)}
			</AnimatePresence>
			<AlertDialog
				isOpen={dialog === 'compress'}
				onOpenChange={(open) => !open && setDialog(undefined)}
				title={`Replace ${model ?? 'the model'} with a compressed copy?`}
				description="Every member's Studio uses the smaller model. The original can't be recovered from Cloud, but copies in robot project folders aren't changed."
				actionLabel="Compress and replace"
				onAction={() => {
					setDialog(undefined);
					void compress();
				}}
			/>
			<AlertDialog
				isOpen={dialog === 'delete'}
				onOpenChange={(open) => !open && setDialog(undefined)}
				title={`Delete ${robot.json.name}?`}
				description={
					cloud ? (
						"It's removed from the Cloud project when you save. Its model stays in the project."
					) : (
						<>
							{"It's removed from "}
							<Code size="inherit">doglog.jsonc</Code> when you save. Its model stays in the folder.
						</>
					)
				}
				actionLabel="Delete robot"
				onAction={() => {
					deleteRobot();
					setDialog(undefined);
				}}
			/>
		</>
	);
}
