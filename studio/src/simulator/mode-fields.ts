import { toastManager } from '@/components/toast';
import { setLiveValue } from '@/data/live-connection';
import { type StringChooser, stringChoosers } from '@/data/string-choosers';
import { distinctSegments } from '@/entries/short-names';
import { setOpMode, simulatorStore } from '@/simulator/connection';
import type { SimulatorView } from '@/simulator/driver-station';
import { simulatorSettingsStore, type SimulatorSettings } from '@/simulator/settings';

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
	void setLiveValue(`${id}/selected`, 'string', option).catch((error: unknown) => {
		toastManager.add({ type: 'error', title: "Couldn't change the selection", description: String(error) });
	});
}
