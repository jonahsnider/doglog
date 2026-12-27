import { AnimatePresence } from 'motion/react';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack } from '@astryxdesign/core/Layout';
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import {
	Table,
	pixel,
	proportional,
	useTableSortable,
	type TableColumn,
	type TableSortState,
} from '@astryxdesign/core/Table';
import { useState, useRef, useEffect, type KeyboardEvent } from 'react';
import { scrollFade } from '@/components/scroll-fade';
import { detectedDevices, hardware } from '@/data/device-names';
import { sourcesStore } from '@/data/source-store';
import { useSelector } from '@tanstack/react-store';
import { toastManager } from '@/components/toast';
import type { DraftRobot } from './config-edits';
import { editDevices, type EditorSession } from './editor-state';
import {
	busNames,
	sortedDevices,
	configuredRows,
	copyCsv,
	deviceRows,
	fields,
	labels,
	newDevice,
	sameAddress,
	sameDevice,
	validateDevices,
	type Field,
} from './devices';
import { DeviceImport } from './device-import-dialog';
import './devices.css';

type Row = ReturnType<typeof deviceRows>[number];

// oxlint-disable-next-line no-warning-comments -- Revisit when the table has spreadsheet support
// TODO: Use Astryx's spreadsheet selection and clipboard support when Table provides it.
function move(event: KeyboardEvent<HTMLInputElement>) {
	const input = event.currentTarget;
	const cell = input.closest('td');
	if (!cell) {
		return;
	}
	let next: Element | null | undefined;
	if (event.key === 'Enter' || event.key === 'ArrowDown') {
		next = cell.parentElement?.nextElementSibling?.children[cell.cellIndex];
	} else if (event.key === 'ArrowUp') {
		next = cell.parentElement?.previousElementSibling?.children[cell.cellIndex];
	} else if (event.key === 'ArrowLeft' && input.selectionEnd === 0) {
		next = cell.previousElementSibling;
	} else if (event.key === 'ArrowRight' && input.selectionStart === input.value.length) {
		next = cell.nextElementSibling;
	}
	const field = next?.querySelector<HTMLInputElement | HTMLSelectElement>('input,select');
	if (field) {
		event.preventDefault();
		field.focus();
		if (field instanceof HTMLInputElement) {
			field.select();
		}
	}
}

export function Devices({
	robot,
	session,
	target,
}: {
	robot: DraftRobot;
	session: EditorSession;
	target: string | undefined;
}) {
	const detected = useSelector(sourcesStore, detectedDevices);
	const rows = robot.rows ?? configuredRows(robot.json.devices);
	const { errors } = validateDevices(rows);
	const saved = session.saved.find((item) => item.key === robot.key);
	const changed = JSON.stringify(saved?.json.devices) !== JSON.stringify(robot.json.devices);
	const [query, setQuery] = useState('');
	const [importing, setImporting] = useState(false);
	const [sort, setSort] = useState<TableSortState<Field>>([{ sortKey: 'id', direction: 'ascending' }]);
	const sortable = useTableSortable<Row, Field>({
		sort,
		onSortChange: (next) => {
			setAdded(undefined);
			setSort(next);
		},
		allowUnsortedState: false,
	});
	const [blank, setBlank] = useState(() => newDevice());
	const [added, setAdded] = useState<string>();
	const [editing, setEditing] = useState<Row>();
	const amend = useRef(false);
	const container = useRef<HTMLDivElement>(null);
	const all = deviceRows(rows, detected);
	const pendingRow = added === undefined ? undefined : all.find((row) => row.key === added);
	const buses = [...new Set([...busNames, ...all.map((row) => row.bus)])];
	const types = [
		...new Set([
			'TalonFX',
			'CANcoder',
			'Pigeon2',
			...detected.map((row) => row.type),
			...rows.map((row) => row.type).filter(Boolean),
		]),
	];
	const visible = sortedDevices(all, sort[0]!, query, editing, pendingRow);
	visible.push({ ...blank, locked: false, inferred: '', ambiguous: false });
	const focus = target === undefined ? undefined : hardware(target.split('/')[0]!, target.split('/')[1] ?? '');
	const focusKey =
		focus &&
		(all.find((row) => sameDevice(row, focus)) ?? all.find((row) => !row.type && sameAddress(row, focus)))?.key;
	useEffect(() => {
		if (focusKey !== undefined) {
			const input = container.current?.querySelector<HTMLInputElement>('[data-device-target]');
			input?.focus();
			input?.select();
		}
	}, [focusKey]);
	function update(row: Row, field: Field, text: string) {
		const { key, name, id, bus, type } = row;
		const item = { key, name, id, bus, type, [field]: text };
		const next = rows.some((r) => r.key === key) ? rows.map((r) => (r.key === key ? item : r)) : [...rows, item];
		editDevices(next, amend.current);
		amend.current = true;
		if (key === blank.key) {
			setAdded(key);
		}
		if (key === blank.key || key === added) {
			setBlank({ ...blank, key: key === blank.key ? newDevice().key : blank.key, bus: item.bus, type: item.type });
		}
	}
	function remove(row: Row) {
		editDevices(
			rows.filter((item) => item.key !== row.key),
			amend.current && row.name === '',
		);
	}
	const columns: TableColumn<Row>[] = fields.map((field) => ({
		key: field,
		header: labels[field],
		sortable: true,
		width: field === 'id' ? pixel(106) : proportional(field === 'name' ? 3 : 2),
		renderCell: (row) => {
			const error = errors.get(row.key)?.[field];
			const readOnly = (editing?.key === row.key ? editing.locked : row.locked) && (field === 'id' || field === 'bus');
			const inferred = field === 'type' && row.inferred !== '';
			const detectedType = field === 'type' && row.locked;
			const observed = detectedType ? detected.filter((device) => sameAddress(row, device)) : [];
			const warning = field === 'type' && row.ambiguous;
			return (
				<div className="device-cell">
					{detectedType ? (
						// oxlint-disable-next-line studio/prefer-form-controls -- The table navigates between native input and select elements with the arrow keys.
						<select
							aria-label="Device type"
							className={row.type ? '' : 'inferred'}
							title={inferred ? 'Detected in the log. Select the type to save it explicitly.' : 'Detected in the log'}
							value={row.type}
							onChange={(event) => {
								amend.current = false;
								update(row, field, event.target.value);
							}}
						>
							{(!row.type || observed.length === 1) && <option value="">{row.inferred || 'Choose type…'}</option>}
							{observed
								.filter((device) => !row.type || device.type === row.type)
								.map((device) => (
									<option key={device.type} value={device.type}>
										{device.type} (explicit)
									</option>
								))}
						</select>
					) : (
						<input
							aria-label={labels[field]}
							data-device-target={(row.key === focusKey && field === 'name') || undefined}
							aria-invalid={Boolean(error)}
							readOnly={readOnly}
							value={row[field]}
							list={field === 'bus' && !readOnly ? 'device-buses' : field === 'type' ? 'device-types' : undefined}
							title={error ?? (readOnly ? 'Detected in the log' : undefined)}
							placeholder={
								{ name: row.locked ? 'Unnamed device' : 'Add device…', type: 'Optional', id: '0–62', bus: 'CAN bus' }[
									field
								]
							}
							onFocus={() => {
								if (row.key !== added && row.key !== blank.key) {
									setAdded(undefined);
								}
								setEditing(row);
								amend.current = false;
							}}
							onKeyDown={move}
							onChange={(event) => update(row, field, event.target.value)}
							onBlur={() => {
								setEditing(undefined);
								if (field === 'name' && amend.current && !row.name) {
									remove(row);
								}
							}}
						/>
					)}
					{error === undefined ? (
						warning ? (
							<small>Multiple types detected</small>
						) : null
					) : (
						<small role="alert">{error}</small>
					)}
				</div>
			);
		},
	}));
	columns.push({
		key: 'actions',
		header: '',
		width: pixel(82),
		renderCell: (row) =>
			rows.some((item) => item.key === row.key) ? (
				<Button size="sm" label="Delete" variant="ghost" onClick={() => remove(row)} />
			) : null,
	});
	return (
		<Card padding={0} className="device-workspace" ref={container}>
			<HStack gap={2} padding={3} vAlign="center">
				<TextInput
					label="Search devices"
					isLabelHidden
					placeholder="Search devices…"
					size="sm"
					value={query}
					onChange={(text) => {
						setAdded(undefined);
						setQuery(text);
					}}
				/>
				<HStack gap={2} className="device-count">
					<Text type="supporting" color="secondary">
						{rows.filter((row) => row.name).length} named
					</Text>
					<Text type="supporting" color="secondary">
						{detected.length} detected
					</Text>
				</HStack>
				<Button
					size="sm"
					label="Copy as CSV"
					isDisabled={rows.length === 0 || errors.size > 0}
					tooltip={
						errors.size > 0 ? 'Fix errors before copying' : rows.length === 0 ? 'Name a device first' : undefined
					}
					onClick={() =>
						void navigator.clipboard.writeText(copyCsv(rows)).then(
							() => toastManager.add({ type: 'success', title: 'Copied device names' }),
							() => toastManager.add({ type: 'error', title: 'Could not copy device names' }),
						)
					}
				/>
				<Button size="sm" variant="primary" label="Import…" onClick={() => setImporting(true)} />
			</HStack>
			<datalist id="device-buses">
				{buses.map((bus) => (
					<option key={bus} value={bus}>
						{bus}
					</option>
				))}
			</datalist>
			<datalist id="device-types">
				{types.map((type) => (
					<option key={type} value={type}>
						{type}
					</option>
				))}
			</datalist>
			<ScrollableArea ref={scrollFade} data-scroll-fade="" label="Devices" className="device-scroll">
				<Table data={visible} idKey="key" columns={columns} density="compact" hasHover plugins={{ sort: sortable }} />
			</ScrollableArea>
			<Divider />
			<HStack gap={2} padding={3} wrap="wrap">
				<Text type="supporting" color="secondary">
					Use / to group devices, e.g. Drive/FrontLeft.
				</Text>
				{changed && <Text type="supporting">Saving can change entry paths. Dashboard references won’t update.</Text>}
			</HStack>
			<AnimatePresence>
				{importing && <DeviceImport rows={rows} detected={detected} buses={buses} close={() => setImporting(false)} />}
			</AnimatePresence>
		</Card>
	);
}
