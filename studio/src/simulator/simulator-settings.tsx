import { TextInput } from '@astryxdesign/core/TextInput';
import { switchSimulator } from '@/data/source';
import { websocketBase } from '@/simulator/target';
import { Icon } from '@astryxdesign/core/Icon';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Text } from '@astryxdesign/core/Text';
import { spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import Gamepad2Icon from 'lucide-react/icons/gamepad-2';
import KeyboardIcon from 'lucide-react/icons/keyboard';
import { useState, useSyncExternalStore } from 'react';
import { AppActionMenu, MenuEntries, type MenuEntry } from '@/components/app-context-menu';
import { SettingsGroup } from '@/components/settings-group';
import { watchUsbGamepads } from '@/simulator/usb-gamepads';
import { gamepads } from '@/simulator/controllers';
import { KeyBindings } from '@/simulator/key-bindings-settings';
import {
	type AssignedController,
	controllerMenu,
	freePort,
	newKeyboard,
	practiceTimings,
	seasonTimings,
	type SimulatorSettings,
	updateSimulatorSettings,
	useSimulatorSettings,
} from '@/simulator/settings';
import { currentSeason } from '@/widgets/field/seasons';

const styles = stylex.create({
	// Match the field label and gap so validation messages grow below the controls.
	reset: {
		marginTop: `calc(${typeScaleVars['--text-label-size']} * ${typeScaleVars['--text-label-leading']} + ${spacingVars['--spacing-1']})`,
	},
});

function setControllers(controllers: AssignedController[]): void {
	updateSimulatorSettings({ controllers });
}

/** Names of plugged in gamepads, updated as they're plugged in and out */
function subscribeGamepads(onChange: () => void): () => void {
	const stop = watchUsbGamepads(onChange);
	addEventListener('gamepadconnected', onChange);
	addEventListener('gamepaddisconnected', onChange);
	return () => {
		stop();
		removeEventListener('gamepadconnected', onChange);
		removeEventListener('gamepaddisconnected', onChange);
	};
}

let gamepadNames: string[] = [];
function connectedGamepads(): string[] {
	const names = gamepads().map((gamepad) => gamepad.id);
	if (names.join('\n') !== gamepadNames.join('\n')) {
		gamepadNames = names;
	}
	return gamepadNames;
}

function PracticeTimings({ settings }: { settings: SimulatorSettings }) {
	const timings = practiceTimings(settings);
	const edited = Object.values(settings.practice).some((timing) => timing !== null);
	const field = (key: keyof typeof timings, label: string) => (
		<NumberInput
			label={label}
			value={timings[key]}
			min={0}
			max={600}
			units="s"
			width={100}
			onChange={(value) => updateSimulatorSettings(({ practice }) => ({ practice: { ...practice, [key]: value } }))}
		/>
	);
	return (
		<VStack gap={1.5}>
			<HStack gap={2} vAlign="start" wrap="wrap">
				{field('auto', 'Auto')}
				{field('delay', 'Delay')}
				{field('teleop', 'Teleop')}
				<Button
					xstyle={styles.reset}
					label="Reset"
					isDisabled={!edited}
					onClick={() => updateSimulatorSettings({ practice: { auto: null, delay: null, teleop: null } })}
				/>
			</HStack>
			<Text type="supporting" color="secondary">
				{currentSeason.match === undefined
					? `Practice match timing, ${seasonTimings.auto} s auto, a ${seasonTimings.delay} s delay, and ${seasonTimings.teleop} s teleop by default.`
					: `Practice match timing, ${currentSeason.year}'s by default.`}
			</Text>
		</VStack>
	);
}

function AddController({
	controllers,
	connected,
	onAddKeyboard,
}: {
	controllers: AssignedController[];
	connected: string[];
	onAddKeyboard: (port: number) => void;
}) {
	const port = freePort(controllers);
	const unassigned = connected.filter(
		(name) => !controllers.some((controller) => controller.type === 'gamepad' && controller.name === name),
	);
	const add = (controller: AssignedController) => setControllers([...controllers, controller]);
	const items: MenuEntry[] =
		port === undefined
			? []
			: [
					{
						label: 'Keyboard',
						onSelect: () => {
							add(newKeyboard(port));
							onAddKeyboard(port);
						},
					},
					...unassigned.map((name) => ({ label: name, onSelect: () => add({ type: 'gamepad', port, name }) })),
				];
	return (
		<DropdownMenu
			menuWidth={240}
			renderTrigger={(trigger) => (
				<Button
					{...trigger}
					label="Add controller"
					isDisabled={port === undefined}
					tooltip={port === undefined ? 'Every port has a controller' : undefined}
				/>
			)}
		>
			<MenuEntries items={items} />
		</DropdownMenu>
	);
}

function ControllerRow({
	controller,
	controllers,
	pluggedIn,
}: {
	controller: AssignedController;
	controllers: AssignedController[];
	pluggedIn: boolean;
}) {
	const name = controller.type === 'keyboard' ? 'Keyboard' : controller.name;
	const ControllerIcon = controller.type === 'keyboard' ? KeyboardIcon : Gamepad2Icon;
	return (
		<ListItem
			startContent={<Icon icon={ControllerIcon} size="md" />}
			label={`Port ${controller.port}`}
			// A fragment wraps on narrow screens, where a string description is cut off
			description={
				<>
					{name}
					{!pluggedIn && ' · Disconnected'}
				</>
			}
			endContent={
				<AppActionMenu
					label="Controller options"
					accessibleLabel={`Port ${controller.port} options`}
					items={() => controllerMenu(controller, controllers)}
				/>
			}
		/>
	);
}

function SimulatorUrl({
	field,
	label,
	description,
	placeholder,
}: {
	field: 'ntUrl' | 'halSimUrl';
	label: string;
	description: string;
	placeholder: string;
}) {
	const saved = useSimulatorSettings()[field];
	const [draft, setDraft] = useState<string>();
	const value = draft ?? saved;
	const invalid = value.trim() !== '' && websocketBase(value) === undefined;
	function apply() {
		if (invalid || draft === undefined) {
			return;
		}
		setDraft(undefined);
		const url = draft.trim();
		if (field === 'ntUrl' && websocketBase(url) !== websocketBase(saved)) {
			updateSimulatorSettings({ ntUrl: url, halSimUrl: '' });
			void switchSimulator();
		} else {
			updateSimulatorSettings({ [field]: url });
		}
	}
	return (
		<TextInput
			label={label}
			description={description}
			placeholder={placeholder}
			value={value}
			onChange={setDraft}
			onBlur={apply}
			onEnter={apply}
			hasClear
			autoComplete="off"
			hasSpellCheck={false}
			status={
				invalid
					? {
							type: 'error',
							message: 'Enter a WebSocket or HTTP URL without credentials, query parameters, or a fragment.',
						}
					: undefined
			}
		/>
	);
}

function SimulatorConnection() {
	const { ntUrl } = useSimulatorSettings();
	return (
		<>
			<SimulatorUrl
				field="ntUrl"
				label="Remote NetworkTables URL"
				description="Paste the forwarded URL for port 5810. Leave blank to use the local simulator."
				placeholder="wss://sim.example.com:8443"
			/>
			{ntUrl !== '' && (
				<SimulatorUrl
					key={websocketBase(ntUrl)}
					field="halSimUrl"
					label="Remote simulator controls URL"
					description="Paste the forwarded URL for port 3300. Leave blank to watch without controls."
					placeholder="wss://sim.example.com:8444"
				/>
			)}
		</>
	);
}

export function SimulatorSettingsFields() {
	const settings = useSimulatorSettings();
	const connected = useSyncExternalStore(subscribeGamepads, connectedGamepads);
	const pluggedIn = new Set(connected);
	const [keyboardPort, setKeyboardPort] = useState<number>();
	const controllers = settings.controllers.toSorted((a, b) => a.port - b.port);
	const keyboards = controllers.filter((controller) => controller.type === 'keyboard');
	const keyboard = keyboards.find((controller) => controller.port === keyboardPort) ?? keyboards[0];

	return (
		<>
			{!STUDIO_IOS && <SimulatorConnection />}
			<PracticeTimings settings={settings} />
			<SettingsGroup title="Controllers">
				{controllers.map((controller) => (
					<ControllerRow
						key={controller.port}
						controller={controller}
						controllers={settings.controllers}
						pluggedIn={controller.type === 'keyboard' || pluggedIn.has(controller.name)}
					/>
				))}
				<ListItem
					label="Add a controller"
					description={<>Gamepads are added when you first press a button</>}
					endContent={
						<AddController controllers={settings.controllers} connected={connected} onAddKeyboard={setKeyboardPort} />
					}
				/>
			</SettingsGroup>
			{keyboard && (
				<KeyBindings
					key={keyboard.port}
					controller={keyboard}
					controllers={settings.controllers}
					ports={keyboards.map(({ port }) => port)}
					onPortChange={setKeyboardPort}
				/>
			)}
		</>
	);
}
