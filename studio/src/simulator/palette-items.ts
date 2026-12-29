import type { RegisteredRouter } from '@tanstack/react-router';
import CableIcon from 'lucide-react/icons/cable';
import FlagIcon from 'lucide-react/icons/flag';
import Gamepad2Icon from 'lucide-react/icons/gamepad-2';
import KeyboardIcon from 'lucide-react/icons/keyboard';
import SettingsIcon from 'lucide-react/icons/settings';
import SquareIcon from 'lucide-react/icons/square';
import type { PaletteItem } from '@/commands/palette-items';
import { stringChoosers } from '@/data/string-choosers';
import { connectControls, disconnectControls, setMode, simulatorStore } from '@/simulator/connection';
import { keyboardDriving, setKeyboardDriving } from '@/simulator/controllers';
import { modes, modeLabels } from '@/simulator/driver-station';
import { modeFields, selectModeField } from '@/simulator/mode-fields';
import { simulatorSettingsStore } from '@/simulator/settings';
import { chooseSimulatorSession, stoppableSimulatorStore, stopSimulator } from '@/simulator/start-simulator';

function modeItems(): PaletteItem[] {
	const view = simulatorStore.get();
	if (view.status !== 'connected') {
		return [];
	}
	return modes[view.version].map((mode) => ({
		id: `simulator:mode:${mode}`,
		label: modeLabels[view.version][mode],
		icon: Gamepad2Icon,
		kind: 'Command',
		checked: mode === view.mode,
		run: () => {
			const current = simulatorStore.get();
			if (current.status === 'connected' && current.mode !== mode) {
				setMode(mode);
			}
		},
	}));
}

function autonomousFields() {
	const view = simulatorStore.get();
	if (view.status !== 'connected' || view.enabled || (view.mode !== 'auto' && view.mode !== 'practice')) {
		return [];
	}
	return modeFields(view, simulatorSettingsStore.get(), stringChoosers.get());
}

function routineItems(fieldId?: string): PaletteItem[] {
	const fields = autonomousFields();
	if (fieldId === undefined && fields.length > 1) {
		return fields.map(({ id, label, value }) => ({
			id: `simulator:chooser:${id}`,
			label,
			detail: value,
			icon: FlagIcon,
			kind: 'Command',
			items: () => routineItems(id),
		}));
	}
	const field = fieldId === undefined ? fields[0] : fields.find(({ id }) => id === fieldId);
	if (!field) {
		return [];
	}
	return field.options.map((option) => ({
		id: `simulator:choice:${field.id}:${option}`,
		label: option,
		icon: FlagIcon,
		kind: 'Command',
		checked: option === field.value,
		run: () => {
			if (autonomousFields().some(({ id }) => id === field.id)) {
				selectModeField(field.id, option);
			}
		},
	}));
}

export function simulatorItems(router: RegisteredRouter): PaletteItem[] {
	const items: PaletteItem[] = [
		{
			id: 'simulator:settings',
			label: 'Open simulator settings',
			icon: SettingsIcon,
			kind: 'Command',
			keywords: ['driver station', 'key bindings', 'controllers'],
			run: () => void router.navigate({ to: '/settings', hash: 'simulator' }),
		},
	];
	if (STUDIO_DESKTOP) {
		items.push({
			id: 'simulator:sessions',
			label: 'Watch simulator session',
			icon: CableIcon,
			kind: 'Command',
			keywords: ['connect', 'wpilib-simulator', 'agent'],
			run: () => void chooseSimulatorSession(),
		});
	}
	const project = stoppableSimulatorStore.get();
	if (project !== undefined) {
		items.push({
			id: 'simulator:stop',
			label: 'Stop simulator',
			icon: SquareIcon,
			kind: 'Command',
			run: () => stopSimulator(project),
		});
	}
	const view = simulatorStore.get();
	if (view.status === 'off') {
		return items;
	}
	const disconnect = view.status === 'connected' || view.status === 'connecting';
	items.push({
		id: 'simulator:controls',
		label: disconnect ? 'Disconnect simulator controls' : 'Connect simulator controls',
		icon: CableIcon,
		kind: 'Command',
		keywords: ['driver station'],
		run: () => {
			const status = simulatorStore.get().status;
			if (disconnect && (status === 'connected' || status === 'connecting')) {
				disconnectControls();
			} else if (!disconnect && status === view.status) {
				connectControls();
			}
		},
	});
	if (view.status !== 'connected') {
		return items;
	}
	items.push({
		id: 'simulator:mode',
		label: 'Switch simulator mode',
		detail: modeLabels[view.version][view.mode],
		icon: Gamepad2Icon,
		kind: 'Command',
		keywords: ['driver station', 'robot mode'],
		items: modeItems,
	});
	if (
		view.robot.enabled &&
		simulatorSettingsStore.get().controllers.some((controller) => controller.type === 'keyboard')
	) {
		const driving = keyboardDriving.get();
		items.push({
			id: 'simulator:keyboard',
			label: driving ? 'Turn off keyboard driving' : 'Turn on keyboard driving',
			icon: KeyboardIcon,
			kind: 'Command',
			keywords: ['simulator', 'toggle keyboard', 'driver station'],
			run: () => {
				if (simulatorStore.get().robot.enabled) {
					setKeyboardDriving(!driving);
				}
			},
		});
	}
	if (autonomousFields().length > 0) {
		items.push({
			id: 'simulator:auto',
			label: 'Select autonomous routine',
			icon: FlagIcon,
			kind: 'Command',
			keywords: ['simulator', 'auto chooser', 'driver station'],
			items: routineItems,
		});
	}
	return items;
}
