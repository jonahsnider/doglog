import { Selector } from '@astryxdesign/core/Selector';
import { useSelector } from '@tanstack/react-store';
import { cloudAccountStore } from '@/cloud/session';
import { toastManager } from '@/components/toast';
import { changeUnit, unitOptions } from '@/change-unit';
import { usePreferredUnits } from '@/settings';

export function UnitSettings() {
	const account = useSelector(cloudAccountStore);
	const units = usePreferredUnits();
	return (
		<>
			{unitOptions.map(({ key, label, automatic, values }) => (
				<Selector
					key={key}
					label={label}
					width={240}
					isReadOnly={account !== null && !account.id}
					options={[
						{ value: 'auto', label: `Automatic (${automatic})` },
						...values.map((value) => ({
							value,
							label: value === 'logged' ? 'As logged' : value,
						})),
					]}
					value={units[key] ?? 'auto'}
					onChange={(value) => {
						void changeUnit(key, value === 'auto' ? null : value).catch(() =>
							toastManager.add({ type: 'error', title: 'Couldn’t save preferred units to Cloud' }),
						);
					}}
				/>
			))}
		</>
	);
}
