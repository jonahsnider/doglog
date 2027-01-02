// The inputs of the controllers assigned to the simulator's ports: keyboard controllers' held keys and gamepads, see the
// simulator-controls spec
import { usbGamepads } from '@/simulator/usb-gamepads';
import { createAtom } from '@tanstack/store';
import { type GamepadInput, gamepadState, keyboardState, releasedState } from '@/simulator/inputs';
import {
	type AssignedController,
	freePort,
	type SimulatorSettings,
	updateSimulatorSettings,
} from '@/simulator/settings';
import type { ControllerState } from '@/widgets/controller/data';

/** `KeyboardEvent.code`s held while the keyboard drives, see `setKeyboardDriving()` */
const heldKeys = new Set<string>();
export const keyboardDriving = createAtom(false);

/** Whether the keyboard drives the robot, shared by all ports with keyboard bindings */
export function setKeyboardDriving(driving: boolean): void {
	keyboardDriving.set(driving);
	if (!driving) {
		heldKeys.clear();
	}
}

export function pressKey(code: string): void {
	heldKeys.add(code);
}

export function releaseKey(code: string): void {
	heldKeys.delete(code);
}

export function releaseKeys(): void {
	heldKeys.clear();
}

export function gamepads(): GamepadInput[] {
	const browser = (navigator.getGamepads?.() ?? []).filter((gamepad): gamepad is Gamepad => gamepad !== null);
	const native = usbGamepads();
	return native.length === 0 ? browser : [...browser, ...native];
}

/** A controller's inputs, `undefined` for a gamepad that isn't plugged in */
function controllerInput(
	controller: AssignedController,
	pads: readonly GamepadInput[],
	enabled: boolean,
): ControllerState | undefined {
	if (controller.type === 'keyboard') {
		return keyboardState(controller.bindings, keyboardDriving.get() && enabled ? heldKeys : new Set());
	}
	const pad = pads.find((gamepad) => gamepad.id === controller.name);
	if (pad === undefined) {
		return undefined;
	}
	// Browsers only send gamepad input to the focused window, this releases it on any that don't
	return document.hasFocus() ? gamepadState(pad) : releasedState;
}

/** Give a gamepad that isn't assigned the first free port when it's first pressed, like the Driver Station */
function assignPressedGamepads(pads: readonly GamepadInput[], settings: SimulatorSettings): void {
	for (const pad of pads) {
		const pressed = pad.buttons.some((button) => button.pressed);
		const assigned = settings.controllers.some(
			(controller) => controller.type === 'gamepad' && controller.name === pad.id,
		);
		const port = freePort(settings.controllers);
		if (pressed && !assigned && port !== undefined && document.hasFocus()) {
			updateSimulatorSettings(({ controllers }) => ({
				controllers: [...controllers, { type: 'gamepad', port, name: pad.id }],
			}));
			return;
		}
	}
}

/** Each port's inputs, leaving out ports without a plugged in controller. Keys only drive an `enabled` robot. */
export function readControllers(
	settings: SimulatorSettings,
	enabled: boolean,
	pads: readonly GamepadInput[],
): Map<number, ControllerState> {
	assignPressedGamepads(pads, settings);
	const inputs = new Map<number, ControllerState>();
	for (const controller of settings.controllers) {
		const input = controllerInput(controller, pads, enabled);
		if (input !== undefined) {
			inputs.set(controller.port, input);
		}
	}
	return inputs;
}
