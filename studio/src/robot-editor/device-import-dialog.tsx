import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Selector } from '@astryxdesign/core/Selector';
import { TextArea } from '@astryxdesign/core/TextArea';
import { useState } from 'react';
import type { Hardware } from '@/data/device-names';
import { editDevices } from './editor-state';
import { fields, labels, type DeviceRow } from './devices';
import { mergeSheet, readSheet } from './device-import';

export function DeviceImport({
	rows,
	detected,
	buses,
	close,
}: {
	rows: readonly DeviceRow[];
	detected: readonly Hardware[];
	buses: string[];
	close: () => void;
}) {
	const [file, setFile] = useState<File | null>(null);
	const [text, setText] = useState('');
	const [error, setError] = useState('');
	const [sheet, setSheet] = useState(() => readSheet(''));
	// oxlint-disable-next-line no-warning-comments -- Track the 2027 bus change here
	// TODO: In 2027, default to the default or most common Systemcore bus.
	const [bus, setBus] = useState('rio');
	function read(value: string) {
		setText(value);
		try {
			setSheet(readSheet(value));
			setError('');
		} catch {
			setSheet(readSheet(''));
			setError('Check the quotes and separators in your data.');
		}
	}
	async function loadFile(chosen: File) {
		try {
			read(await chosen.text());
		} catch {
			setError('Could not read the file.');
		}
	}
	const { header, mapping, records } = sheet;
	const data = header ? records.slice(1) : records;
	const columns = mapping.filter((index) => index >= 0);
	const mapped = mapping[0] !== -1 && mapping[1] !== -1 && new Set(columns).size === columns.length;
	const options = [
		{ value: '-1', label: 'No column' },
		...sheet.columns.map(({ name, index }) => ({
			value: String(index),
			label: header && name ? name : `Column ${index + 1}`,
		})),
	];
	const { preview, rows: merged, valid } = mergeSheet(rows, detected, data, mapping, bus);
	return (
		<Dialog isOpen onOpenChange={(open) => !open && close()} purpose="form" width={740} maxHeight="calc(100dvh - 48px)">
			<Layout
				header={<DialogHeader title="Import devices" onOpenChange={(open) => !open && close()} />}
				content={
					<LayoutContent>
						<div className="device-import">
							<FileInput
								label="CSV file"
								accept=".csv,text/csv"
								value={file}
								onChange={(chosen) => {
									if (Array.isArray(chosen)) {
										return;
									}
									setFile(chosen);
									if (chosen) {
										void loadFile(chosen);
									} else {
										read('');
									}
								}}
							/>
							<TextArea
								label="Paste or edit spreadsheet data"
								rows={4}
								placeholder={'Name,ID,CAN bus,Device type\nDrive/FrontLeft,1,rio,TalonFX'}
								value={text}
								onChange={(value) => {
									setFile(null);
									read(value);
								}}
							/>
							{error && <span role="alert">{error}</span>}
							{records.length > 0 && (
								<>
									<div className="device-actions">
										<CheckboxInput
											label="First row contains headers"
											value={header}
											onChange={(checked) => setSheet({ ...sheet, header: checked })}
										/>
										{mapping[2] === -1 && (
											<label>
												Use CAN bus{' '}
												<input list="import-buses" value={bus} onChange={(event) => setBus(event.target.value)} />
												<datalist id="import-buses">
													{buses.map((value) => (
														<option key={value} value={value}>
															{value}
														</option>
													))}
												</datalist>
											</label>
										)}
									</div>
									<div className="device-mapping">
										{fields.map((field, i) => (
											<Selector
												key={field}
												label={labels[field]}
												width="100%"
												options={options}
												value={String(mapping[i])}
												onChange={(value) =>
													setSheet({ ...sheet, mapping: mapping.map((v, index) => (index === i ? Number(value) : v)) })
												}
											/>
										))}
									</div>
									{mapped ? (
										<div className="device-preview">
											<table aria-label="Device changes">
												<thead>
													<tr>
														<th>Change</th>
														{fields.map((field) => (
															<th key={field}>{labels[field]}</th>
														))}
													</tr>
												</thead>
												<tbody>
													{preview.map(({ row, previous, error: issue, number }) => (
														<tr key={number}>
															<td>{issue ? <span role="alert">{issue}</span> : previous ? 'Update' : 'Add'}</td>
															<td>
																{previous && previous.name !== row.name && `${previous.name} → `}
																{row.name}
															</td>
															<td>{row.id}</td>
															<td>{row.bus}</td>
															<td>{row.type}</td>
														</tr>
													))}
												</tbody>
											</table>
										</div>
									) : (
										<span role="alert">Map Name and ID, using each column only once.</span>
									)}
								</>
							)}
						</div>
					</LayoutContent>
				}
				footer={
					<LayoutFooter>
						<HStack gap={2} hAlign="end">
							<Button variant="ghost" label="Cancel" onClick={close} />
							<Button
								label="Apply changes"
								variant="primary"
								isDisabled={!valid || !mapped || Boolean(error)}
								tooltip={
									data.length === 0
										? 'Provide rows to import'
										: !valid || !mapped
											? 'Fix import errors first'
											: undefined
								}
								onClick={() => {
									editDevices(merged);
									close();
								}}
							/>
						</HStack>
					</LayoutFooter>
				}
			/>
		</Dialog>
	);
}
