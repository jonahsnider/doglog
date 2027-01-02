// What the simulator controls send for each controller: keyboard controllers' keys and gamepads read as Xbox controllers,
// numbered the way the 2026 (NI) or 2027 (FRC) Driver Station numbers them, see the simulator-controls spec
import {
	type ControllerAxis,
	type ControllerButton,
	controllerButtons,
	type ControllerState,
	type Mapping,
	niAxes,
	niButtons,
	sdlAxes,
	sdlButtons,
} from '@/widgets/controller/data';

/** Controls a key can be bound to: each stick direction, the triggers, and every button */
export const keyControls = [
	'leftUp',
	'leftDown',
	'leftLeft',
	'leftRight',
	'leftStick',
	'rightUp',
	'rightDown',
	'rightLeft',
	'rightRight',
	'rightStick',
	'leftTrigger',
	'rightTrigger',
	'leftBumper',
	'rightBumper',
	'faceDown',
	'faceRight',
	'faceLeft',
	'faceUp',
	'up',
	'down',
	'left',
	'right',
	'back',
	'start',
] as const;

export type KeyControl = (typeof keyControls)[number];

/** `KeyboardEvent.code` of each control's key, unbound controls are left out */
export type KeyBindings = Partial<Readonly<Record<KeyControl, string>>>;

/** Keys that leave the card, disable the robot, or move focus, so they're never bound */
export const reservedKeys: ReadonlySet<string> = new Set(['Escape', 'Enter', 'NumpadEnter', 'Tab']);

/** The layout FRC driving simulators use by default */
export const defaultBindings: KeyBindings = {
	leftUp: 'KeyW',
	leftDown: 'KeyS',
	leftLeft: 'KeyA',
	leftRight: 'KeyD',
	rightLeft: 'KeyJ',
	rightRight: 'KeyL',
	rightStick: 'Space',
	leftTrigger: 'ShiftLeft',
	rightTrigger: 'KeyK',
	leftBumper: 'KeyQ',
	rightBumper: 'KeyE',
	faceDown: 'KeyU',
	faceRight: 'KeyO',
	faceLeft: 'KeyI',
	faceUp: 'KeyV',
	up: 'Semicolon',
	down: 'KeyZ',
	left: 'Quote',
	right: 'KeyX',
	back: 'Backspace',
	start: 'KeyR',
};

const keyButtons = [
	'leftStick',
	'rightStick',
	'leftBumper',
	'rightBumper',
	'faceDown',
	'faceRight',
	'faceLeft',
	'faceUp',
	'up',
	'down',
	'left',
	'right',
	'back',
	'start',
] as const satisfies readonly ControllerButton[];

export const releasedState: ControllerState = {
	pressed: new Set(),
	axes: { leftX: 0, leftY: 0, rightX: 0, rightY: 0, leftTrigger: 0, rightTrigger: 0 },
};

/** A stick pushed fully toward the held directions, on the unit circle, opposite directions cancel out */
function stick(up: boolean, down: boolean, left: boolean, right: boolean): [x: number, y: number] {
	const x = Number(right) - Number(left);
	const y = Number(down) - Number(up);
	const length = Math.hypot(x, y);
	return length > 1 ? [x / length, y / length] : [x, y];
}

/** A keyboard controller's state while `held` keys (`KeyboardEvent.code`s) are down. Sticks are +Y down. */
export function keyboardState(bindings: KeyBindings, held: ReadonlySet<string>): ControllerState {
	const isHeld = (control: KeyControl) => {
		const key = bindings[control];
		return key !== undefined && held.has(key);
	};
	const [leftX, leftY] = stick(isHeld('leftUp'), isHeld('leftDown'), isHeld('leftLeft'), isHeld('leftRight'));
	const [rightX, rightY] = stick(isHeld('rightUp'), isHeld('rightDown'), isHeld('rightLeft'), isHeld('rightRight'));
	const pressed = new Set<ControllerButton>(keyButtons.filter((button) => isHeld(button)));
	// Like a D-pad, which can't press opposite directions
	for (const [a, b] of [
		['up', 'down'],
		['left', 'right'],
	] as const) {
		if (pressed.has(a) && pressed.has(b)) {
			pressed.delete(a);
			pressed.delete(b);
		}
	}
	return {
		pressed,
		axes: {
			leftX,
			leftY,
			rightX,
			rightY,
			leftTrigger: Number(isHeld('leftTrigger')),
			rightTrigger: Number(isHeld('rightTrigger')),
		},
	};
}

export type GamepadInput = Pick<Gamepad, 'id' | 'axes'> & {
	vibrationActuator?: Pick<GamepadHapticActuator, 'playEffect' | 'reset'>;
	rumbleUsb?: (left: number, right: number) => Promise<void>;
	buttons: readonly Pick<GamepadButton, 'pressed' | 'value'>[];
};

/** The browser's standard gamepad mapping's buttons, in order, with the triggers as buttons 6 and 7 */
const standardButtons = [
	'faceDown',
	'faceRight',
	'faceLeft',
	'faceUp',
	'leftBumper',
	'rightBumper',
	undefined,
	undefined,
	'back',
	'start',
	'leftStick',
	'rightStick',
	'up',
	'down',
	'left',
	'right',
] as const;

/** A gamepad with the browser's standard mapping as an Xbox controller */
export function gamepadState(gamepad: Pick<GamepadInput, 'axes' | 'buttons'>): ControllerState {
	const pressed = new Set<ControllerButton>();
	for (const [index, button] of standardButtons.entries()) {
		if (button !== undefined && gamepad.buttons[index]?.pressed === true) {
			pressed.add(button);
		}
	}
	const axis = (index: number) => gamepad.axes[index] ?? 0;
	return {
		pressed,
		axes: {
			leftX: axis(0),
			leftY: axis(1),
			rightX: axis(2),
			rightY: axis(3),
			leftTrigger: gamepad.buttons[6]?.value ?? 0,
			rightTrigger: gamepad.buttons[7]?.value ?? 0,
		},
	};
}

const axisNames = [
	'leftX',
	'leftY',
	'rightX',
	'rightY',
	'leftTrigger',
	'rightTrigger',
] as const satisfies readonly ControllerAxis[];

/** WPILib's simulation WebSocket server's joystick fields */
export type JoystickData = { '>axes': number[]; '>buttons': boolean[]; '>povs': number[] };

/** What robot code sees for a port without a controller */
export const unplugged: JoystickData = { '>axes': [], '>buttons': [], '>povs': [] };

/** The D-pad as a POV in degrees, -1 when centered */
function povDegrees(pressed: ReadonlySet<ControllerButton>): number {
	const x = Number(pressed.has('right')) - Number(pressed.has('left'));
	const y = Number(pressed.has('up')) - Number(pressed.has('down'));
	if (x === 0 && y === 0) {
		return -1;
	}
	return (Math.round((Math.atan2(x, y) * 180) / Math.PI) + 360) % 360;
}

/**
 * A controller's state as an Xbox controller in WPILib 2026's numbering (`ni`), with the D-pad as a POV, or WPILib
 * 2027's (`sdl`), with the D-pad as buttons
 */
export function joystickData(state: ControllerState, mapping: Mapping): JoystickData {
	const buttonIndices = mapping === 'sdl' ? sdlButtons : niButtons.xbox;
	const axisIndices = mapping === 'sdl' ? sdlAxes : niAxes.xbox;
	const buttons = Array.from({ length: Math.max(...Object.values(buttonIndices)) + 1 }, () => false);
	for (const button of controllerButtons) {
		const index = buttonIndices[button];
		if (index !== undefined) {
			buttons[index] = state.pressed.has(button);
		}
	}
	const axes = Array.from({ length: axisNames.length }, () => 0);
	for (const axis of axisNames) {
		axes[axisIndices[axis]] = state.axes[axis];
	}
	return { '>axes': axes, '>buttons': buttons, '>povs': mapping === 'sdl' ? [] : [povDegrees(state.pressed)] };
}
