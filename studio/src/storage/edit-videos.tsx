import { Button } from '@astryxdesign/core/Button';
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Dialog, DialogHeader } from '@/components/dialog';
import { RunPicker } from '@/storage/run-picker';
import { type RunOption, unsorted } from '@/storage/video-choices';
import { useState } from 'react';
export type Edit = { field: 'camera' | 'run'; indexes: number[]; value: string };
export function EditVideos({
	edit,
	options,
	close,
	apply,
}: {
	edit: Edit;
	options: RunOption[];
	close: () => void;
	apply: (value: string) => void;
}) {
	const [value, setValue] = useState(edit.value);
	const camera = edit.field === 'camera';
	const title = camera ? 'Set camera' : 'Choose run';
	const valid = camera ? value.trim() !== '' : value === unsorted || options.some((option) => option.value === value);
	return (
		<Dialog isOpen purpose="form" width={520} maxHeight="calc(100dvh - 48px)" onOpenChange={(open) => !open && close()}>
			<Layout
				header={<DialogHeader title={title} onOpenChange={(open) => !open && close()} />}
				content={
					<LayoutContent>
						{camera ? (
							<TextInput
								label="Camera name"
								width="100%"
								value={value}
								onChange={setValue}
								hasAutoFocus
								placeholder="Stands"
							/>
						) : (
							<RunPicker allowUnsorted options={options} value={value} onChange={setValue} />
						)}
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack gap={2} hAlign="end">
							<Button label="Cancel" variant="ghost" onClick={close} />
							<Button
								variant="primary"
								label={edit.indexes.length > 1 ? `Apply to ${edit.indexes.length} videos` : 'Apply'}
								isDisabled={!valid}
								tooltip={
									valid ? undefined : camera ? 'Enter a camera name.' : 'Choose a run or leave the videos unsorted.'
								}
								onClick={() => apply(value.trim())}
							/>
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}

export function VideoActions({
	checked,
	waiting,
	checking,
	matched,
	setEdit,
}: {
	checked: number[];
	waiting: boolean;
	checking: number;
	matched: number;
	setEdit: (edit: Edit) => void;
}) {
	return checked.length > 0 ? (
		<HStack gap={2} vAlign="center">
			<Text type="supporting">{checked.length} selected</Text>
			<Button size="sm" label="Set camera" onClick={() => setEdit({ field: 'camera', indexes: checked, value: '' })} />
			<Button
				size="sm"
				label="Set run"
				isDisabled={waiting}
				tooltip={waiting ? 'Wait for the selected videos to finish checking.' : undefined}
				onClick={() => setEdit({ field: 'run', indexes: checked, value: '' })}
			/>
		</HStack>
	) : (
		<Text type="supporting" color="secondary">
			{checking ? `Checking ${checking} ${checking === 1 ? 'video' : 'videos'}…` : `${matched} matched`}
		</Text>
	);
}
