import { describe, expect, test } from 'vite-plus/test';
import { defaultBindings } from '@/simulator/inputs';
import { bindKey, resetBindings } from '@/simulator/key-bindings';
import type { AssignedController } from '@/simulator/settings';

const twoKeyboards: AssignedController[] = [
	{ type: 'keyboard', port: 0, bindings: { rightTrigger: 'KeyK', leftUp: 'KeyW' } },
	{ type: 'keyboard', port: 1, bindings: { faceUp: 'KeyK' } },
];

describe('bindKey', () => {
	test('takes the key from another controller', () => {
		const { controllers, taken } = bindKey(twoKeyboards, { port: 1, control: 'faceDown' }, 'KeyK');
		expect(taken).toEqual({ port: 0, control: 'rightTrigger' });
		expect(controllers).toEqual([
			{ type: 'keyboard', port: 0, bindings: { leftUp: 'KeyW' } },
			{ type: 'keyboard', port: 1, bindings: { faceDown: 'KeyK' } },
		]);
	});

	test('moves a key between controls on the same controller', () => {
		const { controllers, taken } = bindKey(twoKeyboards, { port: 0, control: 'leftDown' }, 'KeyW');
		expect(taken).toEqual({ port: 0, control: 'leftUp' });
		expect(controllers[0]).toEqual({ type: 'keyboard', port: 0, bindings: { rightTrigger: 'KeyK', leftDown: 'KeyW' } });
	});
});

test('resetBindings takes default keys from other controllers', () => {
	const { controllers, taken } = resetBindings(
		[
			{ type: 'keyboard', port: 0, bindings: { ...defaultBindings, rightUp: 'KeyT' } },
			{ type: 'keyboard', port: 1, bindings: {} },
		],
		1,
	);
	expect(controllers).toEqual([
		{ type: 'keyboard', port: 0, bindings: { rightUp: 'KeyT' } },
		{ type: 'keyboard', port: 1, bindings: defaultBindings },
	]);
	expect(taken).toHaveLength(Object.keys(defaultBindings).length);
	expect(taken.every((binding) => binding.port === 0)).toBe(true);
});
