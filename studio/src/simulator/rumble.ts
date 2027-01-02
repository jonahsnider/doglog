import type { JoystickMessage } from '@/simulator/messages';
import type { GamepadInput } from '@/simulator/inputs';
import type { AssignedController } from '@/simulator/settings';

type Motors = { left: number; right: number };

type Effect = Motors & { pad: GamepadInput };

export function playRumble(effects: Effect[]): void {
	for (const effect of effects) {
		// A browser can expose an actuator but reject the effect.
		void play(effect).catch(() => {});
	}
}

async function play({ pad, left, right }: Effect): Promise<void> {
	if (pad.rumbleUsb) {
		await pad.rumbleUsb(left, right);
	} else if (left === 0 && right === 0) {
		await pad.vibrationActuator?.reset();
	} else {
		await pad.vibrationActuator?.playEffect('dual-rumble', {
			duration: 500,
			strongMagnitude: left / 65535,
			weakMagnitude: right / 65535,
		});
	}
}

// HALSim reports changes to each motor separately. Renew finite effects while controls are connected.
export class Rumble {
	private readonly requested = new Map<number, Motors>();
	private readonly playing = new Map<string, Effect & { refresh: number }>();

	receive({ device, data }: JoystickMessage): void {
		const port = Number(device);
		const previous = this.requested.get(port);
		const left = data['<rumble_left'] ?? previous?.left ?? 0;
		const right = data['<rumble_right'] ?? previous?.right ?? 0;
		if (left || right) {
			this.requested.set(port, { left, right });
		} else {
			this.requested.delete(port);
		}
	}

	update(controllers: readonly AssignedController[], pads: readonly GamepadInput[], now: number): Effect[] {
		const effects: Effect[] = [];
		if (this.requested.size === 0 && this.playing.size === 0) {
			return effects;
		}
		const targets = new Map<string, Motors>();
		for (const controller of controllers) {
			const motors = this.requested.get(controller.port);
			if (controller.type === 'gamepad' && motors) {
				targets.set(controller.name, motors);
			}
		}
		for (const [name, { pad }] of this.playing) {
			if (!targets.has(name) || !pads.some((p) => p.id === name)) {
				effects.push({ pad, left: 0, right: 0 });
				this.playing.delete(name);
			}
		}
		for (const pad of pads) {
			const motors = targets.get(pad.id);
			if (!motors) {
				continue;
			}
			// Match the first pad with this name, just like controller input.
			targets.delete(pad.id);
			const { left, right } = motors;
			const active = this.playing.get(pad.id);
			if (active?.left === left && active.right === right && now < active.refresh) {
				continue;
			}
			this.playing.set(pad.id, { pad, left, right, refresh: now + 250 });
			effects.push({ pad, left, right });
		}
		return effects;
	}

	clear(): Effect[] {
		this.requested.clear();
		return this.update([], [], 0);
	}
}
