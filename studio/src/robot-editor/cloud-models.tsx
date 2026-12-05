// The Robot editor's dialog to remove a Cloud robot's model that no robot uses
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Selector } from '@astryxdesign/core/Selector';
import { useState } from 'react';
import { removeModel } from '@/robot-editor/cloud-model-actions';

/** Remove one of a Cloud robot's models that none of the robots being edited use */
export function RemoveModelDialog({
	models,
	onClose,
	onRemoved,
}: {
	models: readonly string[];
	onClose: () => void;
	onRemoved: () => void;
}) {
	const [model, setModel] = useState<string>();
	const [removing, setRemoving] = useState(false);
	const picked = model ?? models[0];
	const remove = async () => {
		if (picked === undefined) {
			return;
		}
		setRemoving(true);
		if (await removeModel(picked)) {
			onRemoved();
			onClose();
		}
		setRemoving(false);
	};
	return (
		<Dialog isOpen onOpenChange={(open) => !open && onClose()} width={440}>
			<Layout
				height="auto"
				header={<DialogHeader title="Remove a model" onOpenChange={(open) => !open && onClose()} />}
				content={
					<LayoutContent>
						<Selector
							label="Model"
							description="It's deleted from your team's storage for every member. Only models no robot uses are listed."
							isDisabled={models.length === 0}
							placeholder="Every model is used by a robot"
							value={picked}
							options={[...models]}
							onChange={(value) => setModel(value ?? undefined)}
						/>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack gap={2} hAlign="end">
							<Button label="Cancel" variant="ghost" onClick={onClose} />
							<Button
								label="Remove model"
								variant="destructive"
								isLoading={removing}
								isDisabled={picked === undefined}
								onClick={() => void remove()}
							/>
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}
