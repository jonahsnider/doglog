import { toastManager } from '@/components/toast';
import { setLiveValue } from '@/data/live-connection';
import { type StringChooser, stringChoosers } from '@/data/string-choosers';
import { distinctSegments } from '@/entries/short-names';
import { setOpMode, simulatorStore } from '@/simulator/connection';
import type { SimulatorView } from '@/simulator/driver-station';
import { updateSimulatorSettings, simulatorSettingsStore, type SimulatorSettings } from '@/simulator/settings';

/** The choices shown under the mode picker and in the command palette. */
export function modeFields(view: SimulatorView, settings: SimulatorSettings, choosers: readonly StringChooser[]) {
	const { mode } = view;
	const paths = choosers.map(({ path }) => path);
	const fields = (mode === 'auto' || mode === 'practice' ? choosers : []).map(({ path, options, value }) => ({
		id: path,
		label: path.split('/').slice(-distinctSegments(path, paths)).join('/'),
		options,
		value,
		readOnly: view.enabled,
	}));
	if (mode !== 'practice') {
		const options = view.opModes.filter((option) => option.mode === mode).map((option) => option.name);
		if (options.length > 0) {
			fields.push({
				id: 'opMode',
				label: 'OpMode',
				options,
				value: options.find((name) => name === settings.opModes[mode]) ?? options[0],
				readOnly: false,
			});
		}
	}
	return fields;
}

/** The robot can enable or stop offering a choice while the palette is open. */
export function selectModeField(id: string, option: string | null): void {
	const view = simulatorStore.get();
	if (view.status !== 'connected' || option === null) {
		return;
	}
	const field = modeFields(view, simulatorSettingsStore.get(), stringChoosers.get()).find((item) => item.id === id);
	if (!field || field.readOnly || !field.options.includes(option)) {
		return;
	}
	if (id === 'opMode') {
		if (view.mode !== 'practice') {
			setOpMode(view.mode, option);
		}
		return;
	}
	pendingSelections.delete(id);
	updateSimulatorSettings(({ autonomousSelections }) => ({
		autonomousSelections: { ...autonomousSelections, [id]: option },
	}));
	sendSelection(id, option);
}

function sendSelection(id: string, option: string): void {
	void setLiveValue(`${id}/selected`, 'string', option).catch((error: unknown) => {
		toastManager.add({ type: 'error', title: "Couldn't change the selection", description: String(error) });
	});
}

let pendingSelections = new Map<string, string>();

/** Choosers can arrive before or after the controls connect. Restore each at most once. */
function restoreSelections(): void {
	for (const { path, options } of stringChoosers.get()) {
		const option = pendingSelections.get(path);
		if (option !== undefined && options.includes(option)) {
			pendingSelections.delete(path);
			// The displayed value can still be the default while the active option is in transit.
			sendSelection(path, option);
		}
	}
}

export function startRestoringSelections(): void {
	let connected = false;
	simulatorStore.subscribe((view) => {
		if (view.status !== 'connected' || view.enabled) {
			pendingSelections.clear();
		} else if (!connected) {
			pendingSelections = new Map(Object.entries(simulatorSettingsStore.get().autonomousSelections));
			restoreSelections();
		}
		connected = view.status === 'connected';
	});
	stringChoosers.subscribe(restoreSelections);
}
