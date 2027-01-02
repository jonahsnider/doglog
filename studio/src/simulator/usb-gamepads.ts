// Native controllers the macOS webview doesn't see, see src-tauri/src/gamepads.rs.
import type { GamepadInput } from '@/simulator/inputs';
import { invoke } from '@tauri-apps/api/core';

type UsbGamepad = { id: string; axes: number[]; buttons: number[] };

const listeners = new Set<() => void>();
let latest: GamepadInput[] = [];
let sampledAt = 0;
let session = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Don't keep driving with a stale sample if the desktop process stops responding. */
export function usbGamepads(): GamepadInput[] {
	return latest.length > 0 && performance.now() - sampledAt < 100 ? latest : [];
}

async function poll(current: number): Promise<void> {
	const start = performance.now();
	const pads = await invoke<UsbGamepad[]>('usb_gamepads').catch(() => []);
	if (current !== session) {
		return;
	}
	const changed =
		pads.length !== latest.length ||
		usbGamepads().length !== latest.length ||
		pads.some((pad, i) => pad.id !== latest[i]?.id);
	latest = pads.map(({ id, axes, buttons }) => ({
		id,
		axes,
		rumbleUsb: (left, right) => invoke<void>('rumble_usb_gamepad', { id, left, right }),
		buttons: buttons.map((value) => ({ pressed: value > 0.5, value })),
	}));
	sampledAt = start;
	if (changed) {
		for (const listener of listeners) {
			listener();
		}
	}
	// Sample between the simulator's 20 ms ticks. Only check for hotplug when there's no pad.
	timer = setTimeout(() => void poll(current), pads.length > 0 ? 10 : 250);
}

/** Share one poll loop between Settings and the simulator while either is open. */
export function watchUsbGamepads(onChange: () => void): () => void {
	if (!STUDIO_DESKTOP || !navigator.userAgent.includes('Mac')) {
		return () => {};
	}
	listeners.add(onChange);
	if (listeners.size === 1) {
		void poll(session);
	}
	return () => {
		listeners.delete(onChange);
		if (listeners.size === 0) {
			session++;
			clearTimeout(timer);
			latest = [];
		}
	};
}
