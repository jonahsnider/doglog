// Keyboard controllers' key bindings and their names, see the simulator-controls spec's key bindings in Settings
import { defaultBindings, type KeyBindings, type KeyControl, keyControls } from '@/simulator/inputs';
import type { AssignedController } from '@/simulator/settings';

/** Each control's name, ex. in "K was taken from port 0's right trigger" */
export const controlNames: Record<KeyControl, string> = {
	leftUp: 'Left stick up',
	leftDown: 'Left stick down',
	leftLeft: 'Left stick left',
	leftRight: 'Left stick right',
	leftStick: 'Left stick click',
	rightUp: 'Right stick up',
	rightDown: 'Right stick down',
	rightLeft: 'Right stick left',
	rightRight: 'Right stick right',
	rightStick: 'Right stick click',
	leftTrigger: 'Left trigger',
	rightTrigger: 'Right trigger',
	leftBumper: 'Left bumper',
	rightBumper: 'Right bumper',
	faceDown: 'A',
	faceRight: 'B',
	faceLeft: 'X',
	faceUp: 'Y',
	up: 'D-pad up',
	down: 'D-pad down',
	left: 'D-pad left',
	right: 'D-pad right',
	back: 'Back',
	start: 'Start',
};

/** The binding editor's groups, with each control's name in its group */
export const controlGroups: readonly { title: string; controls: readonly (readonly [KeyControl, string])[] }[] = [
	{
		title: 'Left stick',
		controls: [
			['leftUp', 'Up'],
			['leftDown', 'Down'],
			['leftLeft', 'Left'],
			['leftRight', 'Right'],
			['leftStick', 'Click'],
		],
	},
	{
		title: 'Right stick',
		controls: [
			['rightUp', 'Up'],
			['rightDown', 'Down'],
			['rightLeft', 'Left'],
			['rightRight', 'Right'],
			['rightStick', 'Click'],
		],
	},
	{
		title: 'Triggers and bumpers',
		controls: [
			['leftTrigger', 'Left trigger'],
			['rightTrigger', 'Right trigger'],
			['leftBumper', 'Left bumper'],
			['rightBumper', 'Right bumper'],
		],
	},
	{
		title: 'Buttons',
		controls: [
			['faceDown', 'A'],
			['faceRight', 'B'],
			['faceLeft', 'X'],
			['faceUp', 'Y'],
		],
	},
	{
		title: 'D-pad',
		controls: [
			['up', 'Up'],
			['down', 'Down'],
			['left', 'Left'],
			['right', 'Right'],
		],
	},
	{
		title: 'Back and Start',
		controls: [
			['back', 'Back'],
			['start', 'Start'],
		],
	},
];

const keyNames: Record<string, string> = {
	Semicolon: ';',
	Quote: "'",
	Comma: ',',
	Period: '.',
	Slash: '/',
	Backslash: '\\',
	BracketLeft: '[',
	BracketRight: ']',
	Minus: '-',
	Equal: '=',
	Backquote: '`',
	ArrowUp: '↑',
	ArrowDown: '↓',
	ArrowLeft: '←',
	ArrowRight: '→',
	ShiftLeft: 'Left Shift',
	ShiftRight: 'Right Shift',
	ControlLeft: 'Left Ctrl',
	ControlRight: 'Right Ctrl',
	AltLeft: 'Left Alt',
	AltRight: 'Right Alt',
	MetaLeft: 'Left Meta',
	MetaRight: 'Right Meta',
};

/** A `KeyboardEvent.code`'s name, ex. W for `KeyW` */
export function keyName(code: string): string {
	return keyNames[code] ?? code.replace(/^(Key|Digit)/u, '').replace(/^Numpad(.+)/u, 'Numpad $1');
}

/** A control's name in a sentence, ex. right trigger, keeping button letters capitalized */
export function controlName(control: KeyControl): string {
	const name = controlNames[control];
	return name.length === 1 ? name : name[0]!.toLowerCase() + name.slice(1);
}

export function bindingName({ port, control }: Binding): string {
	return `port ${port}'s ${controlName(control)}`;
}

/** Where a key is bound: a control on the keyboard controller on a port */
export type Binding = { readonly port: number; readonly control: KeyControl };

/** Every keyboard controller with its bindings changed by `change`, or only the one on `port` */
function changeBindings(
	controllers: readonly AssignedController[],
	change: (bindings: KeyBindings) => KeyBindings,
	port?: number,
): AssignedController[] {
	return controllers.map((controller) =>
		controller.type === 'keyboard' && (port === undefined || controller.port === port)
			? { ...controller, bindings: change(controller.bindings) }
			: controller,
	);
}

function bindingsOf(controllers: readonly AssignedController[], key: string): Binding[] {
	return controllers.flatMap((controller) =>
		controller.type === 'keyboard'
			? keyControls
					.filter((control) => controller.bindings[control] === key)
					.map((control) => ({ port: controller.port, control }))
			: [],
	);
}

function without(bindings: KeyBindings, drop: (control: string, key: string) => boolean): KeyBindings {
	return Object.fromEntries(Object.entries(bindings).filter(([control, key]) => !drop(control, key)));
}

/** Binds `key` to a control, taking it from the control that had it, since a key drives only one control */
export function bindKey(
	controllers: readonly AssignedController[],
	{ port, control }: Binding,
	key: string,
): { controllers: AssignedController[]; taken: Binding | undefined } {
	const taken = bindingsOf(controllers, key).find((binding) => binding.port !== port || binding.control !== control);
	const freed = changeBindings(controllers, (bindings) => without(bindings, (_, bound) => bound === key));
	return {
		controllers: changeBindings(freed, (bindings) => ({ ...bindings, [control]: key }), port),
		taken,
	};
}

export function unbindKey(
	controllers: readonly AssignedController[],
	{ port, control }: Binding,
): AssignedController[] {
	return changeBindings(controllers, (bindings) => without(bindings, (name) => name === control), port);
}

export function clearBindings(controllers: readonly AssignedController[], port: number): AssignedController[] {
	return changeBindings(controllers, () => ({}), port);
}

/** Gives the keyboard controller on `port` the default key layout, taking its keys from other keyboard controllers */
export function resetBindings(
	controllers: readonly AssignedController[],
	port: number,
): { controllers: AssignedController[]; taken: Binding[] } {
	const keys = new Set(Object.values(defaultBindings));
	const freed = changeBindings(controllers, (bindings) => without(bindings, (_, key) => keys.has(key)));
	return {
		controllers: changeBindings(freed, () => defaultBindings, port),
		taken: [...keys].flatMap((key) => bindingsOf(controllers, key).filter((binding) => binding.port !== port)),
	};
}
