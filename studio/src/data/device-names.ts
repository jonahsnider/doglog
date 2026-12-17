// Renames the devices in vendor logs, which only name them by model and ID, with the names robot projects give them
import { createAtom } from '@tanstack/store';
import type { DataSet } from '@/data/data-set';
import type { Entry } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { sourceState } from '@/data/source-store';
import { loadRobotDevices, type RobotDevices, robotDevicesStore } from '@/three/robot-devices';

/**
 * A device's entry in a vendor log: the path through the vendor name, the CAN bus, the
 * device's model and ID, and the signal, ex. `/Phoenix6/rio/TalonFX-11/Velocity`
 */
const devicePattern = /^(.*?\/(?:Phoenix6|REV))\/(?:([^/]+)\/)?([A-Za-z0-9]+-\d+)(\/.+)$/u;

/** A renamed device's group in the entry browser, see `renamedDevicesStore` */
export type RenamedDevice = { readonly id: string; readonly robot: string };

/** The groups of renamed devices in every log, by path, ex. `/Phoenix6/rio/Shooter/Left` */
export const renamedDevicesStore = createAtom<ReadonlyMap<string, RenamedDevice>>(new Map());

export type Hardware = { bus: string; id: string; type: string };

export function hardware(bus: string, key: string): Hardware {
	const [model, number] = key.split('-');
	return { bus, id: number ?? key, type: number === undefined ? '' : model! };
}

function nameOf({ devices }: RobotDevices, bus: string, key: string, unique: boolean) {
	if (!Object.hasOwn(devices, bus)) {
		return undefined;
	}
	const mappings = devices[bus]!;
	return mappings[key] ?? (unique ? mappings[hardware(bus, key).id] : undefined);
}

/** Resolve bare IDs independently for each recording, counting a device once across all signals. */
function matchRecording(entries: DeviceEntry[], robots: readonly RobotDevices[]) {
	const devices = new Map<string, Hardware>();
	const counts = new Map<string, number>();
	for (const { bus, id } of entries) {
		const key = `${bus}/${id}`;
		if (devices.has(key)) {
			continue;
		}
		const device = hardware(bus, id);
		devices.set(key, device);
		const address = `${bus}/${device.id}`;
		counts.set(address, (counts.get(address) ?? 0) + 1);
	}
	const matches: RobotDevices[] = [];
	let most = 0;
	for (const robot of robots) {
		let count = 0;
		for (const { bus, id, type } of devices.values()) {
			if (nameOf(robot, bus, `${type}-${id}`, counts.get(`${bus}/${id}`) === 1) !== undefined) {
				count++;
			}
		}
		if (count > most) {
			matches.length = 0;
			most = count;
		}
		if (count > 0 && count === most) {
			matches.push(robot);
		}
	}
	return { matches, devices, counts };
}

type DeviceEntry = { entry: Entry; original: string; bus: string; id: string; signal: string };

function recordings(data: DataSet) {
	const logs = new Map<string, DeviceEntry[]>();
	for (const entry of data.entries.values()) {
		const original = entry.device?.original ?? entry.name;
		const match = entry instanceof FieldEntry ? null : devicePattern.exec(original);
		if (match && (match[2] !== undefined || match[1]!.endsWith('/REV'))) {
			const [, log = '', bus = 'rio', id = '', signal = ''] = match;
			let devices = logs.get(log);
			if (!devices) {
				devices = [];
				logs.set(log, devices);
			}
			devices.push({ entry, original, bus, id, signal });
		}
	}

	return logs;
}

type DeviceTarget = { device: Hardware; robot: string | undefined };
// Index groups when applying names. Opening an entry menu must not scan every signal in every log.
const deviceGroups = new WeakMap<DataSet, Map<string, DeviceTarget>>();

export function detectedDevices(): Hardware[] {
	const all = new Map<string, Hardware>();
	for (const data of sourceState.logData.values()) {
		for (const { device } of deviceGroups.get(data)?.values() ?? []) {
			all.set(`${device.bus}/${device.type}-${device.id}`, device);
		}
	}
	return [...all.values()];
}

export function deviceTarget(path: string) {
	for (const data of sourceState.logData.values()) {
		const groups = deviceGroups.get(data);
		if (!groups) {
			continue;
		}
		const entry = data.entries.get(path);
		const signal = entry && devicePattern.exec(entry.device?.original ?? entry.name)?.[4];
		const target = groups.get(signal === undefined ? path : path.slice(0, -signal.length));
		if (target) {
			return target;
		}
	}
	return undefined;
}

/**
 * Rename the devices in each vendor log in `data`, including files embedded in it, with the names of the closest
 * robot, see `matchRecording()`. Devices the robot doesn't name get their names from the log back.
 */
export function renameDevices(data: DataSet, robots: readonly RobotDevices[]): void {
	const groups = new Map<string, DeviceTarget>();
	deviceGroups.set(data, groups);
	const names = new Map<Entry, string>();
	for (const devices of recordings(data).values()) {
		const { matches, counts, devices: hardwareByKey } = matchRecording(devices, robots);
		const robot = matches.at(-1);
		for (const { entry, original, bus, id, signal } of devices) {
			const name = robot && nameOf(robot, bus, id, counts.get(`${bus}/${hardware(bus, id).id}`) === 1);
			entry.device = name === undefined ? undefined : { original, id, robot: robot!.robot };
			const renamed =
				name === undefined ? original : `${original.slice(0, -signal.length - id.length)}${name}${signal}`;
			const group = renamed.slice(0, -signal.length);
			if (!groups.has(group)) {
				groups.set(group, {
					device: hardwareByKey.get(`${bus}/${id}`)!,
					robot: matches.length === 1 ? robot?.robot : undefined,
				});
			}
			if (renamed !== entry.name) {
				names.set(entry, renamed);
			}
		}
	}
	data.renameEntries(names);
}

function showRenamedDevices(): void {
	const groups = new Map<string, RenamedDevice>();
	for (const data of sourceState.logData.values()) {
		for (const { name, device } of data.entries.values()) {
			if (device) {
				// The entry's name without the signal at its end
				const signal = devicePattern.exec(device.original)![4]!;
				groups.set(name.slice(0, -signal.length), { id: device.id, robot: device.robot });
			}
		}
	}
	renamedDevicesStore.set(groups);
}

let started = false;

/** Rename every log's devices whenever the robots' device names change, and check for changes when the window is focused */
function start(): void {
	if (started) {
		return;
	}
	started = true;
	robotDevicesStore.subscribe(() => {
		const robots = robotDevicesStore.get();
		if (robots !== undefined) {
			for (const data of sourceState.logData.values()) {
				renameDevices(data, robots);
			}
			showRenamedDevices();
		}
	});
	void loadRobotDevices();
	// A failed preload resolves without a module while web-entry reloads the page.
	void import('@/three/robot-projects').then((projects) => projects?.watchRobotProjects());
}

/** Apply project names to newly loaded devices, see `renameDevices()` */
export function nameDevices(data: DataSet): void {
	start();
	renameDevices(data, robotDevicesStore.get() ?? []);
	showRenamedDevices();
}
