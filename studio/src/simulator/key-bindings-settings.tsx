// Settings' key bindings for a keyboard controller, see the simulator-controls spec's key bindings in Settings
import { AlertDialog } from '@astryxdesign/core/AlertDialog';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { Text } from '@astryxdesign/core/Text';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { getHotkeyManager } from '@tanstack/react-hotkeys';
import XIcon from 'lucide-react/icons/x';
import { useEffect, useState } from 'react';
import { SettingsGroup } from '@/components/settings-group';
import { toastManager } from '@/components/toast';
import { reservedKeys } from '@/simulator/inputs';
import {
	type Binding,
	bindingName,
	bindKey,
	clearBindings,
	controlGroups,
	controlName,
	controlNames,
	keyName,
	resetBindings,
	unbindKey,
} from '@/simulator/key-bindings';
import { type AssignedController, updateSimulatorSettings } from '@/simulator/settings';

const styles = stylex.create({
	groups: {
		display: 'grid',
		gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
		gap: spacingVars['--spacing-3'],
		alignItems: 'start',
	},
});

function setControllers(controllers: AssignedController[]): void {
	updateSimulatorSettings({ controllers });
}

/** A control's key, which is bound by clicking it and pressing a key, see the spec's key bindings in Settings */
function BindingRow({
	binding,
	label,
	keyCode,
	controllers,
}: {
	binding: Binding;
	label: string;
	keyCode: string | undefined;
	controllers: AssignedController[];
}) {
	const [listening, setListening] = useState(false);
	// Keeps Studio's shortcuts from acting on the key being bound
	useEffect(
		() => (listening ? getHotkeyManager().activateScope('simulator', { exclusive: true }) : undefined),
		[listening],
	);
	let buttonLabel = 'Unbound';
	if (listening) {
		buttonLabel = 'Press a key';
	} else if (keyCode !== undefined) {
		buttonLabel = keyName(keyCode);
	}
	return (
		<ListItem
			label={label}
			endContent={
				<HStack gap={1} vAlign="center">
					<Button
						size="sm"
						variant={listening ? 'primary' : 'secondary'}
						label={buttonLabel}
						aria-label={`${controlNames[binding.control]}: ${buttonLabel}`}
						onClick={() => setListening(true)}
						onBlur={() => setListening(false)}
						onKeyDown={(event: React.KeyboardEvent) => {
							if (!listening || event.code === 'Tab') {
								// Tab moves focus, which stops listening
								return;
							}
							event.preventDefault();
							event.stopPropagation();
							if (event.code === 'Escape') {
								setListening(false);
								return;
							}
							if (reservedKeys.has(event.code) || event.repeat) {
								return;
							}
							const result = bindKey(controllers, binding, event.code);
							setControllers(result.controllers);
							setListening(false);
							if (result.taken !== undefined) {
								toastManager.add({
									title: `Moved ${keyName(event.code)} from ${bindingName(result.taken)}`,
								});
							}
						}}
					/>
					<IconButton
						size="sm"
						variant="ghost"
						label={`Unbind ${controlNames[binding.control]}`}
						icon={<XIcon />}
						isDisabled={keyCode === undefined}
						onClick={() => setControllers(unbindKey(controllers, binding))}
					/>
				</HStack>
			}
		/>
	);
}

type Confirm = { kind: 'reset' | 'clear'; port: number };

function confirmText(
	controllers: AssignedController[],
	{ kind, port }: Confirm,
): { title: string; description: string } {
	if (kind === 'clear') {
		const keyboard = controllers.find((controller) => controller.port === port);
		const count = keyboard?.type === 'keyboard' ? Object.keys(keyboard.bindings).length : 0;
		return {
			title: `Clear port ${port}'s key bindings?`,
			description: `Unbinds its ${count === 1 ? 'key' : `${count} keys`}.`,
		};
	}
	const { taken } = resetBindings(controllers, port);
	const ports = [...new Set(taken.map((binding) => binding.port))].toSorted((x, y) => x - y);
	const takenText = ports
		.map((from) => {
			const controls = taken.filter((binding) => binding.port === from).map(({ control }) => controlName(control));
			return ` Takes ${controls.length === 1 ? 'a key' : `${controls.length} keys`} from port ${from}: ${controls.join(', ')}.`;
		})
		.join('');
	return {
		title: `Reset port ${port}'s key bindings?`,
		description: `Binds the default keys, replacing its current ones.${takenText}`,
	};
}

/** A keyboard controller's key bindings, with Reset to defaults and Clear bindings */
export function KeyBindings({
	controller,
	controllers,
}: {
	controller: Extract<AssignedController, { type: 'keyboard' }>;
	controllers: AssignedController[];
}) {
	const [confirm, setConfirm] = useState<Confirm>();
	const text = confirm === undefined ? undefined : confirmText(controllers, confirm);
	return (
		<VStack gap={2}>
			<HStack gap={2} vAlign="center" wrap="wrap">
				<Text type="label" weight="semibold">
					Port {controller.port} keys
				</Text>
				<HStack gap={1}>
					<Button
						size="sm"
						label="Reset to defaults"
						onClick={() => setConfirm({ kind: 'reset', port: controller.port })}
					/>
					<Button
						size="sm"
						label="Clear bindings"
						isDisabled={Object.keys(controller.bindings).length === 0}
						onClick={() => setConfirm({ kind: 'clear', port: controller.port })}
					/>
				</HStack>
			</HStack>
			<div {...stylex.props(styles.groups)}>
				{controlGroups.map((group) => (
					<SettingsGroup key={group.title} title={group.title}>
						{group.controls.map(([control, label]) => (
							<BindingRow
								key={control}
								binding={{ port: controller.port, control }}
								label={label}
								keyCode={controller.bindings[control]}
								controllers={controllers}
							/>
						))}
					</SettingsGroup>
				))}
			</div>
			{confirm !== undefined && text !== undefined && (
				<AlertDialog
					isOpen
					onOpenChange={(open) => !open && setConfirm(undefined)}
					title={text.title}
					description={text.description}
					actionLabel={confirm.kind === 'reset' ? 'Reset' : 'Clear'}
					actionVariant="destructive"
					onAction={() => {
						setConfirm(undefined);
						if (confirm.kind === 'reset') {
							setControllers(resetBindings(controllers, confirm.port).controllers);
						} else {
							setControllers(clearBindings(controllers, confirm.port));
						}
					}}
				/>
			)}
		</VStack>
	);
}
