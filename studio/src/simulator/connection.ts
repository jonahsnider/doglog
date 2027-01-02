// Controls a simulation through WPILib's single-client WebSocket server, see the simulator-controls spec
import { playRumble, Rumble } from '@/simulator/rumble';
import { watchUsbGamepads } from '@/simulator/usb-gamepads';
import { createAtom } from '@tanstack/store';
import { parseMessage } from '@/simulator/messages';
import { sourcesStore } from '@/data/source-store';
import { controlsTarget } from '@/simulator/target';
import {
	driverStationData,
	type ControlStatus,
	type Mode,
	type Reported,
	type Requested,
	readReport,
	running,
	type Running,
	type SimulatorVersion,
	type SimulatorView,
	unknownReport,
} from '@/simulator/driver-station';
import { gamepads, readControllers, releaseKeys, setKeyboardDriving } from '@/simulator/controllers';
import { joystickData, type JoystickData, unplugged } from '@/simulator/inputs';
import {
	ports,
	practiceTimings,
	type SimulatorSettings,
	simulatorSettingsStore,
	updateSimulatorSettings,
} from '@/simulator/settings';
import type { ControllerState } from '@/widgets/controller/data';

const rumble = new Rumble();
let server = controlsTarget(undefined, '', '');
/** Like the Driver Station, which sends the robot its state every 20 ms */
const period = 20;
/** The version shown until the simulator reports its state, change it when WPILib 2027 is the current season */
const fallbackVersion: SimulatorVersion = 2026;
/** Wait for the initial state messages before sending inputs so a robot left enabled stays enabled. */
const settleTime = 200;

let status: ControlStatus = 'off';
let socket: WebSocket | undefined;
let reported: Reported = unknownReport;
/** What the user asked the robot to do */
type Request = Pick<Requested, 'enabled' | 'mode' | 'practiceStart'>;
const disabledRequest: Request = { enabled: false, mode: 'teleop', practiceStart: undefined };
let requested = disabledRequest;
let stopGamepads: (() => void) | undefined;
let timer: ReturnType<typeof setInterval> | undefined;

export const simulatorStore = createAtom<SimulatorView>(view());
/** The inputs Studio sends on each port with a controller, for the controller widget */
export const sentInputsStore = createAtom<ReadonlyMap<number, ControllerState>>(new Map());
let sentKey = '';

function version(): SimulatorVersion {
	return reported.version ?? fallbackVersion;
}

function fullRequest(settings: SimulatorSettings): Requested {
	const opModes: Partial<Record<Exclude<Mode, 'practice'>, string>> = {};
	for (const mode of ['auto', 'teleop', 'test'] as const) {
		const options = reported.opModes.filter((option) => option.mode === mode);
		const picked = options.find((option) => option.name === settings.opModes[mode]) ?? options[0];
		if (picked !== undefined) {
			opModes[mode] = picked.id;
		}
	}
	return { ...requested, station: settings.station, gameData: settings.gameData, opModes };
}

function view(now = Date.now()): SimulatorView {
	const robot = running(fullRequest(simulatorSettingsStore.get()), practiceTimings(simulatorSettingsStore.get()), now);
	return {
		status,
		version: version(),
		mode: requested.mode,
		enabled: requested.enabled,
		robot: { ...robot, matchTime: robot.matchTime < 0 ? -1 : Math.ceil(robot.matchTime) },
		opModes: reported.opModes,
		gamepads: gamepads().map((gamepad) => gamepad.id),
	};
}

/** Update `simulatorStore` when what it shows changed, it's checked every 20 ms */
function publish(now?: number): void {
	const next = view(now);
	const previous = simulatorStore.get();
	if (previous.status !== next.status || previous.robot.enabled !== next.robot.enabled) {
		setKeyboardDriving(next.status === 'connected' && next.robot.enabled);
	}
	if (JSON.stringify(next) !== JSON.stringify(previous)) {
		simulatorStore.set(next);
	}
}

function send(type: 'DriverStation' | 'Joystick', device: string, data: object): void {
	if (socket?.readyState === WebSocket.OPEN) {
		socket.send(JSON.stringify({ type, device, data }));
	}
}

/** Send the robot's state and every port's inputs, the Driver Station message last since it's when robot code reads them */
function sendState(joystick: (port: number) => JoystickData, robot: Running, settings: SimulatorSettings): void {
	for (const port of ports) {
		send('Joystick', String(port), joystick(port));
	}
	send('DriverStation', '', driverStationData(version(), robot, fullRequest(settings)));
}

function tick(): void {
	const now = Date.now();
	const settings = simulatorSettingsStore.get();
	let robot = running(fullRequest(settings), practiceTimings(settings), now);
	if (robot.phase === 'done' && requested.enabled) {
		// A practice match ends disabled
		requested = { ...requested, enabled: false, practiceStart: undefined };
		robot = running(fullRequest(settings), practiceTimings(settings), now);
	}
	const mapping = version() === 2027 ? 'sdl' : 'ni';
	const pads = gamepads();
	const sent = readControllers(settings, robot.enabled, pads);
	playRumble(rumble.update(settings.controllers, pads, performance.now()));
	sendState(
		(port) => {
			const input = sent.get(port);
			return input === undefined ? unplugged : joystickData(input, mapping);
		},
		robot,
		settings,
	);
	const key = JSON.stringify([...sent].map(([port, input]) => [port, [...input.pressed], input.axes]));
	if (key !== sentKey) {
		sentKey = key;
		sentInputsStore.set(sent);
	}
	publish(now);
}

function stopSending(): void {
	playRumble(rumble.clear());
	stopGamepads?.();
	stopGamepads = undefined;
	clearInterval(timer);
	timer = undefined;
	if (sentKey !== '') {
		sentKey = '';
		sentInputsStore.set(new Map());
	}
}

function setStatus(next: ControlStatus): void {
	status = next;
	publish();
}

/** Disable the robot and release every input, since the simulator keeps the last state a client sent */
function release(): void {
	playRumble(rumble.clear());
	releaseKeys();
	requested = { ...requested, enabled: false, practiceStart: undefined };
	if (timer !== undefined) {
		const settings = simulatorSettingsStore.get();
		sendState(() => unplugged, running(fullRequest(settings), practiceTimings(settings), Date.now()), settings);
	}
}

/** Close the connection without releasing the robot, see `release()` */
function close(next: ControlStatus): void {
	const closing = socket;
	socket = undefined;
	stopSending();
	closing?.close();
	setStatus(next);
}

/** Connect the controls to the simulator, replacing a connection that's open */
export function connectControls(): void {
	if (server.url === undefined) {
		return;
	}
	if (socket !== undefined) {
		release();
		close(status);
	}
	reported = unknownReport;
	requested = disabledRequest;
	let ws: WebSocket;
	try {
		ws = new WebSocket(server.url);
	} catch {
		// Browsers block insecure connections from some pages, see `isReachable()`
		setStatus('unavailable');
		return;
	}
	socket = ws;
	let opened = false;
	let heard = false;
	setStatus('connecting');
	ws.addEventListener('open', () => {
		opened = true;
	});
	ws.addEventListener('message', (event) => {
		if (socket !== ws || typeof event.data !== 'string') {
			return;
		}
		if (!heard) {
			heard = true;
			setTimeout(() => {
				if (socket === ws) {
					if (!reported.enabled) {
						requested = { ...requested, mode: simulatorSettingsStore.get().mode ?? reported.mode };
					}
					status = 'connected';
					stopGamepads = watchUsbGamepads(() => publish());
					timer = setInterval(tick, period);
					tick();
				}
			}, settleTime);
		}
		const message = parseMessage(event.data);
		if (message?.type === 'Joystick') {
			rumble.receive(message);
		} else if (message !== undefined) {
			reported = readReport(reported, message.data);
			if (timer === undefined) {
				requested = { ...requested, enabled: reported.enabled, mode: reported.mode };
			}
			publish();
		}
	});
	ws.addEventListener('close', () => {
		if (socket !== ws) {
			return;
		}
		// The server accepts a second client's connection, then closes it before sending anything
		close(opened ? (heard ? 'disconnected' : 'taken') : 'unavailable');
	});
}

/** Disable the robot, release its inputs, and let another program control the simulator */
export function disconnectControls(): void {
	release();
	close('disconnected');
}

export function setEnabled(enabled: boolean): void {
	if (timer === undefined) {
		return;
	}
	requested = {
		...requested,
		enabled,
		practiceStart: enabled && requested.mode === 'practice' ? Date.now() : undefined,
	};
	tick();
}

/** Change the mode, disabling the robot first, like the Driver Station */
export function setMode(mode: Mode): void {
	updateSimulatorSettings({ mode });
	requested = { ...requested, mode, enabled: false, practiceStart: undefined };
	if (timer === undefined) {
		publish();
	} else {
		tick();
	}
}

/** Pick a WPILib 2027 OpMode for `mode`, disabling the robot first */
export function setOpMode(mode: Exclude<Mode, 'practice'>, name: string): void {
	updateSimulatorSettings(({ opModes }) => ({ opModes: { ...opModes, [mode]: name } }));
	setMode(requested.mode);
}

export function startSimulatorControls(): void {
	const follow = () => {
		const { live } = sourcesStore.get();
		const { ntUrl, halSimUrl } = simulatorSettingsStore.get();
		const next = controlsTarget(live?.status === 'connected' ? live.host : undefined, ntUrl, halSimUrl);
		if (next.url === server.url && next.watch === server.watch) {
			return;
		}
		server = next;
		if (server.url === undefined || server.watch) {
			release();
			close(server.watch ? 'disconnected' : 'off');
		} else {
			connectControls();
		}
	};
	sourcesStore.subscribe(follow);
	simulatorSettingsStore.subscribe(follow);
	follow();
	addEventListener('pagehide', release);
	addEventListener('blur', releaseKeys);
	addEventListener('gamepadconnected', () => publish());
	addEventListener('gamepaddisconnected', () => publish());
}
