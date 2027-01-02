import { expect, test } from 'vite-plus/test';
import { parseMessage } from '@/simulator/messages';
import { Rumble } from '@/simulator/rumble';
import type { AssignedController } from '@/simulator/settings';

const controllers: AssignedController[] = [
	{ type: 'keyboard', port: 0, bindings: {} },
	{ type: 'gamepad', port: 2, name: 'browser' },
	{ type: 'gamepad', port: 5, name: 'usb' },
];

function receive(rumble: Rumble, device: string, data: Record<string, number>): void {
	const message = parseMessage(JSON.stringify({ type: 'Joystick', device, data }));
	if (message?.type === 'Joystick') {
		rumble.receive(message);
	}
}

const usb = { id: 'usb', axes: [], buttons: [] };
const browser = { id: 'browser', axes: [], buttons: [] };
const pads = [usb, browser];

test('routes partial reports by port and stops the old gamepad on reassignment', () => {
	const rumble = new Rumble();
	receive(rumble, '0', { '<rumble_left': 65535 });
	receive(rumble, '2', { '<rumble_left': 65535, '<rumble_right': 21845 });
	expect(rumble.update(controllers, pads, 0)).toEqual([{ pad: browser, left: 65535, right: 21845 }]);
	receive(rumble, '2', { '<rumble_left': 0 });
	expect(rumble.update(controllers, pads, 20)).toEqual([{ pad: browser, left: 0, right: 21845 }]);
	expect(rumble.update([{ type: 'gamepad', port: 2, name: 'usb' }], pads, 40)).toEqual([
		{ pad: browser, left: 0, right: 0 },
		{ pad: usb, left: 0, right: 21845 },
	]);
	expect(rumble.clear()).toEqual([{ pad: usb, left: 0, right: 0 }]);
	expect(rumble.update(controllers, pads, 60)).toEqual([]);
});

test('renews sustained effects, ignores invalid reports and stops on zero', () => {
	const rumble = new Rumble();
	receive(rumble, '5', { '<rumble_right': 65535 });
	const effect = { pad: usb, left: 0, right: 65535 };
	expect(rumble.update(controllers, pads, 0)).toEqual([effect]);
	receive(rumble, '5', { '<rumble_right': 65536 });
	receive(rumble, '05', { '<rumble_right': 0 });
	expect(rumble.update(controllers, pads, 20)).toEqual([]);
	expect(rumble.update(controllers, pads, 260)).toEqual([effect]);
	receive(rumble, '5', { '<rumble_right': 0 });
	expect(rumble.update(controllers, pads, 280)).toEqual([{ pad: usb, left: 0, right: 0 }]);
});
