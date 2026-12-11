import { getEntryKind } from '@doglog/dashboards/data/entry-kind';
import { expect, test } from 'vite-plus/test';
import type { Entry } from '@/data/data-store';
import { createSamples, type Value } from '@/data/samples';
import { defaultBindings, joystickData, keyboardState } from '@/simulator/inputs';
import { findController, readController } from '@/widgets/controller/data';

function entry(name: string, type: string, value: Value): Entry {
	const samples = createSamples(getEntryKind(type));
	samples.push(0, value);
	return { name, type, kind: getEntryKind(type), samples, metadata: {} };
}

/** What robot code would log for what Studio sends, read back the way the controller widget reads logs */
function readBack(keys: string[], year: 2026 | 2027) {
	const data = joystickData(keyboardState(defaultBindings, new Set(keys)), year === 2027 ? 'sdl' : 'ni');
	const entries = new Map(
		[
			entry('/DS:joystick0/buttons', 'boolean[]', data['>buttons']),
			entry('/DS:joystick0/axes', 'float[]', data['>axes']),
			entry('/DS:joystick0/povs', 'int64[]', data['>povs']),
			...(year === 2027 ? [entry('/DS:opMode', 'string', 'Teleop')] : []),
		].map((item) => [item.name, item]),
	);
	return readController(
		findController(0, (name) => entries.get(name))!,
		'xbox',
		0,
	);
}

test.each([2026, 2027] as const)('%i simulators see each key on its Xbox control', (year) => {
	// A, Y, right bumper, back, right stick click, D-pad up, left trigger, right stick left
	const state = readBack(['KeyU', 'KeyV', 'KeyE', 'Backspace', 'Space', 'Semicolon', 'ShiftLeft', 'KeyJ'], year);
	expect([...state.pressed].toSorted()).toEqual(
		['back', 'faceDown', 'faceUp', 'rightBumper', 'rightStick', 'up'].toSorted(),
	);
	expect(state.axes).toEqual({ leftX: 0, leftY: 0, rightX: -1, rightY: 0, leftTrigger: 1, rightTrigger: 0 });
});

test('forward is -Y, like a stick pushed away from the driver', () => {
	expect(readBack(['KeyW'], 2026).axes.leftY).toBe(-1);
});

test('diagonals stay on the unit circle, opposite keys cancel', () => {
	const diagonal = readBack(['KeyW', 'KeyD'], 2026).axes;
	expect(diagonal.leftX).toBeCloseTo(Math.SQRT1_2);
	expect(diagonal.leftY).toBeCloseTo(-Math.SQRT1_2);
	expect(readBack(['KeyW', 'KeyS', 'KeyD'], 2026).axes).toMatchObject({ leftX: 1, leftY: 0 });
});

test('2026 D-pad diagonals are POV angles', () => {
	// Down and left
	expect(joystickData(keyboardState(defaultBindings, new Set(['KeyZ', 'Quote'])), 'ni')['>povs']).toEqual([225]);
	expect(readBack(['KeyZ', 'Quote'], 2026).pressed).toEqual(new Set(['down', 'left']));
	expect(joystickData(keyboardState(defaultBindings, new Set()), 'ni')['>povs']).toEqual([-1]);
});
