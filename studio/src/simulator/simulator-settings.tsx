// Settings' Simulator section: practice timings, assigned controllers, and key bindings, see the simulator-controls spec
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { ListItem } from '@astryxdesign/core/List';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Text } from '@astryxdesign/core/Text';
import Gamepad2Icon from 'lucide-react/icons/gamepad-2';
import KeyboardIcon from 'lucide-react/icons/keyboard';
import { useSyncExternalStore } from 'react';
import { AppActionMenu, MenuEntries, type MenuEntry } from '@/components/app-context-menu';
import { SettingsGroup } from '@/components/settings-group';
import { UtilityPageSection } from '@/components/utility-page';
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

const iconSize = 20;

function setControllers(controllers: AssignedController[]): void {
	updateSimulatorSettings({ controllers });
}

/** Names of plugged in gamepads, updated as they're plugged in and out */
function subscribeGamepads(onChange: () => void): () => void {
	addEventListener('gamepadconnected', onChange);
	addEventListener('gamepaddisconnected', onChange);
	return () => {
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
			<HStack gap={2} vAlign="end" wrap="wrap">
				{field('auto', 'Auto')}
				{field('delay', 'Delay')}
				{field('teleop', 'Teleop')}
				<Button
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

function AddController({ controllers, connected }: { controllers: AssignedController[]; connected: string[] }) {
	const port = freePort(controllers);
	const unassigned = connected.filter(
		(name) => !controllers.some((controller) => controller.type === 'gamepad' && controller.name === name),
	);
	const add = (controller: AssignedController) => setControllers([...controllers, controller]);
	const items: MenuEntry[] =
		port === undefined
			? []
			: [
					{ label: 'Keyboard', onSelect: () => add(newKeyboard(port)) },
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
	const Icon = controller.type === 'keyboard' ? KeyboardIcon : Gamepad2Icon;
	return (
		<ListItem
			startContent={<Icon aria-hidden="true" size={iconSize} />}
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

export function SimulatorSettingsSection() {
	const settings = useSimulatorSettings();
	const connected = useSyncExternalStore(subscribeGamepads, connectedGamepads);
	const pluggedIn = new Set(connected);
	const controllers = settings.controllers.toSorted((a, b) => a.port - b.port);

	return (
		<UtilityPageSection
			id="simulator"
			title="Simulator"
			description="Controllers and practice matches for driving the simulator from the sidebar."
		>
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
					description="Gamepads are added when you first press a button"
					endContent={<AddController controllers={settings.controllers} connected={connected} />}
				/>
			</SettingsGroup>
			{controllers.map(
				(controller) =>
					controller.type === 'keyboard' && (
						<KeyBindings key={controller.port} controller={controller} controllers={settings.controllers} />
					),
			)}
		</UtilityPageSection>
	);
}
