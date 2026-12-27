import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
import { Table } from '@astryxdesign/core/Table';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { scrollFade } from '@/components/scroll-fade';
import { Dialog, DialogHeader } from '@/components/dialog';
import { HStack, VStack, Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout';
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
						<VStack gap={3} className="device-import">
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
								status={error ? { type: 'error', message: error } : undefined}
								onChange={(value) => {
									setFile(null);
									read(value);
								}}
							/>
							{records.length > 0 && (
								<>
									<HStack gap={2} vAlign="end" wrap="wrap">
										<CheckboxInput
											label="First row contains headers"
											value={header}
											onChange={(checked) => setSheet({ ...sheet, header: checked })}
										/>
										{mapping[2] === -1 && (
											<>
												{/* TextInput forwards native list to the input, keeping suggestions and free-form bus names. */}
												<TextInput label="Use CAN bus" {...{ list: 'import-buses' }} value={bus} onChange={setBus} />
												<datalist id="import-buses">
													{buses.map((value) => (
														<option key={value} value={value}>
															{value}
														</option>
													))}
												</datalist>
											</>
										)}
									</HStack>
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
										<ScrollableArea
											ref={scrollFade}
											data-scroll-fade=""
											label="Device changes"
											className="device-preview"
										>
											<Table
												aria-label="Device changes"
												density="compact"
												data={preview}
												idKey="number"
												columns={[
													{
														key: 'change',
														header: 'Change',
														renderCell: ({ error: issue, previous }) =>
															issue ? (
																<Text type="supporting" role="alert" className="device-error">
																	{issue}
																</Text>
															) : previous ? (
																'Update'
															) : (
																'Add'
															),
													},
													{
														key: 'name',
														header: labels.name,
														renderCell: ({ row, previous }) =>
															previous && previous.name !== row.name ? `${previous.name} → ${row.name}` : row.name,
													},
													{ key: 'id', header: labels.id, renderCell: ({ row }) => row.id },
													{ key: 'bus', header: labels.bus, renderCell: ({ row }) => row.bus },
													{ key: 'type', header: labels.type, renderCell: ({ row }) => row.type },
												]}
											/>
										</ScrollableArea>
									) : (
										<Banner role="alert" status="error" title="Map Name and ID, using each column only once." />
									)}
								</>
							)}
						</VStack>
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
