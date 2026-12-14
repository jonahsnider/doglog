import { deviceNamesSchema, type DeviceNames } from '@doglog/dashboards/three/project-schema';
import { hardware, type Hardware } from '@/data/device-names';
import { createId } from '@doglog/dashboards/lib/random-id';

export const fields = ['name', 'id', 'bus', 'type'] as const;
export type Field = (typeof fields)[number];
export const labels = { name: 'Name', id: 'ID', bus: 'CAN bus', type: 'Device type' };
export type DeviceRow = Hardware & { key: string; name: string };
export const busNames = ['rio', 'Default Name', 'can_s0', 'can_s1', 'can_s2', 'can_s3', 'can_s4'];
export const sameAddress = (a: Hardware, b: Hardware) => a.bus === b.bus && a.id === b.id;
export const sameDevice = (a: Hardware, b: Hardware) => sameAddress(a, b) && a.type === b.type;

export function configuredRows(devices: DeviceNames = {}): DeviceRow[] {
	return Object.entries(devices).flatMap(([bus, values]) =>
		Object.entries(values).map(([key, name]) => Object.assign(hardware(bus, key), { name, key: `${bus}/${key}` })),
	);
}

export function validateDevices(rows: readonly DeviceRow[]) {
	const errors = new Map<string, Partial<Record<Field, string>>>();
	const buses = new Map<string, Map<string, string>>();
	for (const row of rows) {
		const { name, id, bus, type, key } = row;
		const issues: Partial<Record<Field, string>> = {};
		if (!name.trim() || name.startsWith('/') || name.endsWith('/') || name.includes('//')) {
			issues.name = 'Enter a name with no empty groups';
		}
		if (!bus.trim() || bus.includes('/') || bus === '__proto__') {
			issues.bus = 'Enter a bus without /';
		}
		if (!/^(?:[0-9]|[1-5][0-9]|6[0-2])$/u.test(id)) {
			issues.id = 'Use 0–62';
		}
		if (!/^[A-Za-z0-9]*$/u.test(type)) {
			issues.type = 'Use letters and numbers';
		}
		for (const other of rows) {
			if (row === other) {
				continue;
			}
			if (sameDevice(row, other)) {
				issues.id = 'Duplicate device';
			} else if (sameAddress(row, other) && !type) {
				issues.type = 'Choose a type for this shared ID';
			}
			if (name === other.name || name.startsWith(`${other.name}/`) || other.name.startsWith(`${name}/`)) {
				issues.name = 'Names must be unique and cannot name a group';
			}
		}
		const values = buses.get(bus) ?? new Map<string, string>();
		values.set(type ? `${type}-${id}` : id, name);
		buses.set(bus, values);
		if (Object.keys(issues).length > 0) {
			errors.set(key, issues);
		}
	}
	const devices = Object.fromEntries([...buses].map(([bus, values]) => [bus, Object.fromEntries(values)]));
	if (errors.size === 0) {
		const result = deviceNamesSchema.safeParse(devices);
		if (!result.success) {
			for (const issue of result.error.issues) {
				const row = rows.find(
					(r) => r.bus === issue.path[0] && (r.type ? `${r.type}-${r.id}` : r.id) === issue.path[1],
				);
				if (row) {
					errors.set(row.key, { name: issue.message });
				}
			}
		}
	}
	return { devices: rows.length > 0 ? devices : undefined, errors };
}

export function deviceRows(rows: readonly DeviceRow[], detected: readonly Hardware[]) {
	const combined = [...rows];
	for (const device of detected) {
		const shared = detected.some((other) => sameAddress(device, other) && other.type !== device.type);
		if (!rows.some((row) => sameDevice(device, row) || (!shared && !row.type && sameAddress(device, row)))) {
			combined.push({
				...device,
				type: shared ? device.type : '',
				name: '',
				key: `detected/${device.bus}/${device.type}-${device.id}`,
			});
		}
	}
	return combined.map((row) => {
		const observed = detected.filter((device) => sameAddress(row, device));
		const locked = observed.some((device) => !row.type || device.type === row.type);
		return {
			key: row.key,
			id: row.id,
			bus: row.bus,
			name: row.name,
			type: row.type,
			locked,
			inferred: !row.type && observed.length === 1 ? observed[0]!.type : '',
			ambiguous: !row.type && observed.length > 1,
		};
	});
}

export function newDevice(previous?: DeviceRow): DeviceRow {
	return { key: createId(), name: '', id: '', bus: previous?.bus ?? 'rio', type: previous?.type ?? '' };
}

export function copyCsv(rows: readonly DeviceRow[]) {
	return [fields.map((field) => labels[field]), ...rows.map((row) => fields.map((field) => row[field]))]
		.map((values) =>
			values.map((value) => (/[",\r\n]/u.test(value) ? `"${value.replaceAll('"', '""')}"` : value)).join(','),
		)
		.join('\r\n');
}

type Row = ReturnType<typeof deviceRows>[number];

/** Keep the active cell in place through partial edits and the new row beside the blank one. */
export function sortedDevices(
	all: Row[],
	sort: { sortKey: Field; direction: string },
	query: string,
	editing: Row | undefined,
	pendingRow: Row | undefined,
) {
	const original = (row: Row) => (editing?.key === row.key ? editing : row);
	const value = (row: Row, field: Field) => (field === 'type' ? row.type || row.inferred : row[field]);
	const visible = all.filter(
		(row) =>
			row.key === editing?.key || fields.some((field) => value(row, field).toLowerCase().includes(query.toLowerCase())),
	);
	visible.sort((left, right) => {
		const a = original(left),
			b = original(right);

		const { sortKey, direction } = sort;
		return (
			value(a, sortKey).localeCompare(value(b, sortKey), undefined, { numeric: true }) *
				(direction === 'ascending' ? 1 : -1) ||
			Number(a.id) - Number(b.id) ||
			a.bus.localeCompare(b.bus) ||
			value(a, 'type').localeCompare(value(b, 'type'))
		);
	});
	const pending = pendingRow === undefined ? -1 : visible.indexOf(pendingRow);
	if (pending >= 0) {
		visible.push(...visible.splice(pending, 1));
	}
	return visible;
}
