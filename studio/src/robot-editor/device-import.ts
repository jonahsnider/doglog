import { parse } from 'csv-parse/browser/esm/sync';
import { fields, type Field, type DeviceRow, newDevice, sameAddress, sameDevice, validateDevices } from './devices';
import type { Hardware } from '@/data/device-names';

const aliases: Record<Field, string[]> = {
	name: ['name', 'label', 'devicename', 'devicelabel'],
	id: ['id', 'canid', 'deviceid'],
	bus: ['bus', 'canbus', 'network'],
	type: ['model', 'type', 'devicetype', 'devicemodel'],
};
export function readSheet(text: string) {
	const first = text.split(/\r?\n/u)[0] ?? '';
	const records: string[][] = parse(text, {
		bom: true,
		delimiter: first.includes('\t') ? '\t' : ',',
		skip_empty_lines: true,
		relax_column_count: true,
		trim: true,
	});
	const headers = records[0] ?? [];
	const recognized = headers.map((value) =>
		fields.find((field) => aliases[field].includes(value.toLowerCase().replaceAll(/[ _-]/gu, ''))),
	);
	const header = recognized.filter(Boolean).length >= 2;
	const mapping = fields.map((field, index) =>
		header ? recognized.indexOf(field) : index < headers.length ? index : -1,
	);
	return { header, mapping, records, columns: headers.map((name, index) => ({ name, index })) };
}

export function mergeSheet(
	existing: readonly DeviceRow[],
	detected: readonly Hardware[],
	records: string[][],
	mapping: number[],
	bus: string,
) {
	const rows = [...existing];
	const used = new Set<string>();
	const preview = records.map((values, index) => {
		const [name = '', id = '', network = bus, type = ''] = mapping.map((column) => values[column]?.trim());
		const device = { name, id, bus: network, type };
		const atAddress = existing.filter((row) => sameAddress(row, device));
		const exact = atAddress.find((row) => sameDevice(row, device));
		const single = atAddress.length === 1 ? atAddress[0] : undefined;
		const previous = exact ?? (single && (!type || (!single.type && !used.has(single.key))) ? single : undefined);
		const row = { ...(previous ?? newDevice()), ...device, type: type || (previous?.type ?? '') };
		let error = '';
		const models = new Set(
			[...atAddress, ...detected.filter((other) => sameAddress(other, row))].map((other) => other.type).filter(Boolean),
		);
		if (!type && models.size > 1) {
			error = 'Specify a type for this shared ID';
		}
		if (used.has(row.key)) {
			error = 'Repeated device';
		}
		used.add(row.key);
		if (previous) {
			rows[existing.indexOf(previous)] = row;
		} else {
			rows.push(row);
		}
		return { row, previous, error, number: index + 1 };
	});
	const { errors } = validateDevices(rows);
	for (const item of preview) {
		item.error ||= Object.values(errors.get(item.row.key) ?? {}).join(', ');
	}
	return { rows, preview, valid: preview.length > 0 && errors.size === 0 && preview.every((item) => !item.error) };
}
