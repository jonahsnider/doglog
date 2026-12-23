import { AnimatePresence } from 'motion/react';
// Settings' key bindings for a keyboard controller, see the simulator-controls spec's key bindings in Settings
import { Icon } from '@astryxdesign/core/Icon';
import { AlertDialog } from '@/components/dialog';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Card } from '@astryxdesign/core/Card';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { spacingVars, colorVars, radiusVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { getHotkeyManager } from '@tanstack/react-hotkeys';
import XIcon from 'lucide-react/icons/x';
import { useEffect, useState } from 'react';
import { SettingsHeading } from '@/components/settings-group';
import { Kbd } from '@/components/shortcut';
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
import { bindingMarker } from './markers.stylex';

const styles = stylex.create({
	groups: {
		display: 'grid',
		gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, max(30%, 11rem)), 1fr))',
		gap: spacingVars['--spacing-3'],
		alignItems: 'start',
	},
	heading: { paddingInline: spacingVars['--spacing-1'] },
	row: { display: 'flex', alignItems: 'center' },
	binding: {
		display: 'flex',
		flexGrow: 1,
		flexWrap: 'wrap',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: spacingVars['--spacing-1'],
		paddingInline: spacingVars['--spacing-1'],
		minHeight: '1.75rem',
		borderRadius: radiusVars['--radius-inner'],
		backgroundColor: { default: 'transparent', ':hover': colorVars['--color-overlay-hover'] },
		fontSize: typeScaleVars['--text-supporting-size'],
		textAlign: 'start',
		cursor: 'pointer',
	},
	unbind: {
		width: '1.75rem',
		flexShrink: 0,
		opacity: {
			default: 1,
			'@media (hover: hover)': {
				default: 0,
				[stylex.when.ancestor(':hover', bindingMarker)]: 1,
				[stylex.when.ancestor(':focus-within', bindingMarker)]: 1,
			},
		},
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
		<div {...stylex.props(styles.row, bindingMarker)}>
			<button
				type="button"
				{...stylex.props(styles.binding)}
				aria-label={`${controlNames[binding.control]}: ${buttonLabel}`}
				data-binding-key={listening || undefined}
				onClick={(event) => {
					event.currentTarget.focus();
					setListening(true);
				}}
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
			>
				<span>{label}</span>
				{listening || keyCode !== undefined ? (
					<Kbd>{buttonLabel}</Kbd>
				) : (
					<Text type="supporting" color="secondary">
						—
					</Text>
				)}
			</button>
			<div {...stylex.props(styles.unbind)}>
				{keyCode !== undefined && (
					<IconButton
						size="sm"
						variant="ghost"
						label={`Unbind ${controlNames[binding.control]}`}
						icon={<Icon icon={XIcon} />}
						onClick={() => setControllers(unbindKey(controllers, binding))}
					/>
				)}
			</div>
		</div>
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
	ports,
	onPortChange,
}: {
	ports: number[];
	onPortChange: (port: number) => void;
	controller: Extract<AssignedController, { type: 'keyboard' }>;
	controllers: AssignedController[];
}) {
	const [confirm, setConfirm] = useState<Confirm>();
	const text = confirm === undefined ? undefined : confirmText(controllers, confirm);
	return (
		<VStack gap={2}>
			<HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
				<HStack gap={2} vAlign="center">
					<SettingsHeading>Key bindings</SettingsHeading>
					{ports.length > 1 ? (
						<Selector
							label="Keyboard"
							isLabelHidden
							size="sm"
							width={108}
							value={String(controller.port)}
							options={ports.map((port) => ({ label: `Port ${port}`, value: String(port) }))}
							onChange={(value) => {
								if (value !== null) {
									onPortChange(Number(value));
								}
							}}
						/>
					) : (
						<Text type="supporting" color="secondary">
							Port {controller.port}
						</Text>
					)}
				</HStack>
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
			<Card variant="muted" padding={3} width="100%">
				<div {...stylex.props(styles.groups)}>
					{controlGroups.map((group) => (
						<VStack gap={0} key={group.title}>
							<Text type="supporting" weight="semibold" color="secondary" xstyle={styles.heading}>
								{group.title}
							</Text>
							{group.controls.map(([control, label]) => (
								<BindingRow
									key={control}
									binding={{ port: controller.port, control }}
									label={label}
									keyCode={controller.bindings[control]}
									controllers={controllers}
								/>
							))}
						</VStack>
					))}
				</div>
			</Card>
			<AnimatePresence>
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
			</AnimatePresence>
		</VStack>
	);
}
