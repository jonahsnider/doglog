// The simulator controls card's controls, below its main action, see `SimulatorControlsCard`
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { TextInput } from '@astryxdesign/core/TextInput';
import { colorVars, spacingVars, typeScaleVars } from '@astryxdesign/core/theme/tokens.stylex';
import * as stylex from '@stylexjs/stylex';
import { useSelector } from '@tanstack/react-store';
import { AnimatePresence, domAnimation, LazyMotion } from 'motion/react';
import { SectionRow } from '@/entries/section-body';
import { modeFields, selectModeField } from '@/simulator/mode-fields';
import { stringChoosers } from '@/data/string-choosers';
import ChevronDownIcon from 'lucide-react/icons/chevron-down';
import KeyboardIcon from 'lucide-react/icons/keyboard';
import { Switch } from '@astryxdesign/core/Switch';
import { keyboardDriving, setKeyboardDriving } from '@/simulator/controllers';
import { MenuEntries } from '@/components/app-context-menu';
import type { SimulatorView } from '@/simulator/driver-station';
import {
	type AssignedController,
	controllerMenu,
	defaultKeyboard,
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
	field: { paddingTop: spacingVars['--spacing-2'] },
	controls: {
		display: 'flex',
		flexDirection: 'column',
		gap: spacingVars['--spacing-2'],
		paddingTop: spacingVars['--spacing-2'],
	},
	row: {
		display: 'flex',
		gap: spacingVars['--spacing-1-5'],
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
	keyboard: {
		display: 'flex',
		alignItems: 'center',
		justifyContent: 'space-between',
		gap: spacingVars['--spacing-1'],
		flexWrap: 'wrap',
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
					endContent={<ChevronDownIcon size={14} />}
					label={
						controller.type === 'keyboard'
							? `Port ${controller.port}`
							: `${controller.port} ${pluggedIn ? name : `${name} (Disconnected)`}`
					}
					tooltip={pluggedIn ? `${name} on port ${controller.port}` : `${name} isn't plugged in`}
				/>
			)}
		>
			<MenuEntries items={controllerMenu(controller, controllers)} />
		</DropdownMenu>
	);
}

function ModeFields({ view }: { view: SimulatorView }) {
	const settings = useSimulatorSettings();
	const choosers = useSelector(stringChoosers);
	return (
		<LazyMotion features={domAnimation} strict>
			<AnimatePresence initial={false}>
				{modeFields(view, settings, choosers).map(({ id, label, options, value, readOnly }) => (
					<SectionRow key={id}>
						<div {...stylex.props(styles.field)}>
							<Selector
								label={label}
								isLabelHidden={id === 'opMode'}
								size="sm"
								width="100%"
								options={options}
								value={value}
								placeholder="Choose an option"
								isReadOnly={readOnly}
								onChange={(option) => selectModeField(id, option)}
							/>
						</div>
					</SectionRow>
				))}
			</AnimatePresence>
		</LazyMotion>
	);
}

function Controllers({ view, controllers }: { view: SimulatorView; controllers: readonly AssignedController[] }) {
	const driving = useSelector(keyboardDriving);
	const sorted = controllers.toSorted((a, b) => a.port - b.port);
	const keyboards = sorted.filter((controller) => controller.type === 'keyboard');
	const gamepads = sorted.filter((controller) => controller.type === 'gamepad');
	const connected = new Set(view.gamepads);
	if (controllers.length === 0) {
		return (
			<>
				<Button
					size="sm"
					width="100%"
					icon={<KeyboardIcon />}
					label="Add keyboard"
					onClick={() => updateSimulatorSettings({ controllers: [defaultKeyboard] })}
				/>
				<span {...stylex.props(styles.note)}>Or connect a gamepad and press any button on it.</span>
			</>
		);
	}
	return (
		<>
			{keyboards.length > 0 && (
				<div {...stylex.props(styles.keyboard)}>
					<Switch
						size="sm"
						label="Keyboard"
						value={driving}
						isDisabled={!view.robot.enabled}
						disabledMessage="Enable the robot to drive with the keyboard"
						onChange={(on, event) => {
							setKeyboardDriving(on);
							// Let the first Space press drive instead of flipping the switch back.
							if (on) {
								event.currentTarget.blur();
							}
						}}
					/>
					<div {...stylex.props(styles.controllers)}>
						{keyboards.map((controller) => (
							<ControllerChip key={controller.port} controller={controller} controllers={controllers} pluggedIn />
						))}
					</div>
				</div>
			)}
			{gamepads.length > 0 && (
				<div {...stylex.props(styles.controllers)}>
					{gamepads.map((controller) => (
						<ControllerChip
							key={controller.port}
							controller={controller}
							controllers={controllers}
							pluggedIn={connected.has(controller.name)}
						/>
					))}
				</div>
			)}
		</>
	);
}

export function SimulatorControlsBody({ view }: { view: SimulatorView }) {
	const settings = useSimulatorSettings();
	if (view.status === 'taken') {
		return (
			<span {...stylex.props(styles.note, styles.field)}>
				Live data still updates. Choose Connect controls once the other app disconnects.
			</span>
		);
	}
	if (view.status === 'unavailable') {
		return (
			<span {...stylex.props(styles.note, styles.field)}>
				{"Turn on WPILib's WebSocket server in build.gradle with "}
				<span {...stylex.props(styles.code)}>wpi.sim.addWebsocketsServer().defaultEnabled = true</span>, then turn off
				the simulation GUI or its Driver Station with Turn off DS, since it overwrites controller input.
			</span>
		);
	}
	if (view.status !== 'connected') {
		return null;
	}

	return (
		<>
			<ModeFields view={view} />
			<div {...stylex.props(styles.row, styles.field)}>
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
			<LazyMotion features={domAnimation} strict>
				<AnimatePresence initial={false}>
					<SectionRow key={settings.controllers.length === 0 ? 'empty' : 'assigned'}>
						<div {...stylex.props(styles.controls)}>
							<Controllers view={view} controllers={settings.controllers} />
						</div>
					</SectionRow>
				</AnimatePresence>
			</LazyMotion>
		</>
	);
}
