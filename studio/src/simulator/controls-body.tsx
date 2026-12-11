// The simulator controls card's controls, below its status line, see `SimulatorControlsCard`
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { MenuEntries } from '@/components/app-context-menu';
import { setEnabled, setMode, setOpMode } from '@/simulator/connection';
import { modeLabels, modes, type SimulatorView } from '@/simulator/driver-station';
import {
	type AssignedController,
	controllerMenu,
	stations,
	updateSimulatorSettings,
	useSimulatorSettings,
} from '@/simulator/settings';

const stationLabels = {
	red1: 'Red 1',
	red2: 'Red 2',
	red3: 'Red 3',
	blue1: 'Blue 1',
	blue2: 'Blue 2',
	blue3: 'Blue 3',
} as const;

const styles = stylex.create({
	row: {
		display: 'flex',
		gap: spacingVars['--spacing-1-5'],
		minWidth: 0,
	},
	grow: {
		flex: 1,
		minWidth: 0,
	},
	controllers: {
		display: 'flex',
		flexWrap: 'wrap',
		gap: spacingVars['--spacing-1'],
	},
	note: {
		color: colorVars['--color-text-secondary'],
		fontSize: typeScaleVars['--text-supporting-size'],
		textWrap: 'pretty',
	},
	driving: {
		color: colorVars['--color-text-success'],
	},
	code: {
		fontFamily: 'var(--font-family-code)',
		overflowWrap: 'anywhere',
	},
});

/** A controller's chip: its port and name, with `controllerMenu()` */
function ControllerChip({
	controller,
	controllers,
	pluggedIn,
}: {
	controller: AssignedController;
	controllers: readonly AssignedController[];
	pluggedIn: boolean;
}) {
	const name = controller.type === 'keyboard' ? 'Keyboard' : controller.name;
	return (
		<DropdownMenu
			menuWidth={200}
			renderTrigger={(trigger) => (
				<Button
					{...trigger}
					size="sm"
					variant="secondary"
					label={`${controller.port} ${pluggedIn ? name : `${name} (Disconnected)`}`}
					tooltip={pluggedIn ? name : `${name} isn't plugged in`}
				/>
			)}
		>
			<MenuEntries items={controllerMenu(controller, controllers)} />
		</DropdownMenu>
	);
}

function keyboardHint(view: SimulatorView, driving: boolean, focused: boolean): string {
	if (driving) {
		return 'Driving with the keyboard. Esc to stop.';
	}
	return view.enabled && !focused ? 'Click to drive with the keyboard' : 'Enable the robot to drive with the keyboard';
}

export function SimulatorControlsBody({
	view,
	driving,
	focused,
}: {
	view: SimulatorView;
	driving: boolean;
	focused: boolean;
}) {
	const settings = useSimulatorSettings();
	if (view.status === 'taken') {
		return (
			<span {...stylex.props(styles.note)}>
				Live data still updates. Choose Connect controls once the other app disconnects.
			</span>
		);
	}
	if (view.status === 'unavailable') {
		return (
			<span {...stylex.props(styles.note)}>
				{"Turn on WPILib's WebSocket server in build.gradle with "}
				<span {...stylex.props(styles.code)}>wpi.sim.addWebsocketsServer().defaultEnabled = true</span>, then turn off
				the simulation GUI or its Driver Station with Turn off DS, since it overwrites controller input.
			</span>
		);
	}
	if (view.status !== 'connected') {
		return null;
	}

	const labels = modeLabels[view.version];
	const opModeMode = view.mode === 'practice' ? undefined : view.mode;
	const opModes = view.opModes.filter((option) => option.mode === opModeMode);
	const hasKeyboard = settings.controllers.some((controller) => controller.type === 'keyboard');
	const gamepads = new Set(view.gamepads);
	return (
		<>
			<SegmentedControl
				label="Mode"
				size="sm"
				layout="fill"
				value={view.mode}
				onChange={(value) => {
					const mode = modes[view.version].find((option) => option === value);
					if (mode !== undefined) {
						setMode(mode);
					}
				}}
			>
				{modes[view.version].map((mode) => (
					<SegmentedControlItem key={mode} value={mode} label={labels[mode]} />
				))}
			</SegmentedControl>
			{opModeMode !== undefined && opModes.length > 0 && (
				<Selector
					label="OpMode"
					isLabelHidden
					size="sm"
					width="100%"
					options={opModes.map((option) => option.name)}
					value={opModes.find((option) => option.name === settings.opModes[opModeMode])?.name ?? opModes[0]!.name}
					onChange={(name) => {
						if (name !== null) {
							setOpMode(opModeMode, name);
						}
					}}
				/>
			)}
			<div {...stylex.props(styles.row)}>
				<Button
					size="sm"
					variant={view.enabled ? 'primary' : 'secondary'}
					label="Enable"
					xstyle={styles.grow}
					onClick={() => setEnabled(true)}
				/>
				<Button
					size="sm"
					variant={view.enabled ? 'secondary' : 'destructive'}
					label="Disable"
					xstyle={styles.grow}
					onClick={() => setEnabled(false)}
				/>
			</div>
			<div {...stylex.props(styles.row)}>
				<Selector
					label="Alliance station"
					isLabelHidden
					size="sm"
					width="100%"
					options={stations.map((station) => ({ value: station, label: stationLabels[station] }))}
					value={settings.station}
					onChange={(value) => {
						const station = stations.find((option) => option === value);
						if (station !== undefined) {
							updateSimulatorSettings({ station });
						}
					}}
				/>
				<TextInput
					label="Game data"
					isLabelHidden
					size="sm"
					width="100%"
					placeholder="Game data"
					autoComplete="off"
					hasSpellCheck={false}
					value={settings.gameData}
					onChange={(gameData) => updateSimulatorSettings({ gameData })}
				/>
			</div>
			<div {...stylex.props(styles.controllers)}>
				{settings.controllers
					.toSorted((a, b) => a.port - b.port)
					.map((controller) => (
						<ControllerChip
							key={controller.port}
							controller={controller}
							controllers={settings.controllers}
							pluggedIn={controller.type === 'keyboard' || gamepads.has(controller.name)}
						/>
					))}
				{settings.controllers.length === 0 && <span {...stylex.props(styles.note)}>No controllers</span>}
			</div>
			{hasKeyboard && (
				<span {...stylex.props(styles.note, driving && styles.driving)}>{keyboardHint(view, driving, focused)}</span>
			)}
		</>
	);
}
