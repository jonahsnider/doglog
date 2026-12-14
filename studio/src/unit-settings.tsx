import { Selector } from '@astryxdesign/core/Selector';
import {
	unitChoices,
	unitKeys,
	setPreferredUnit,
	type UnitPreferences,
} from '@doglog/dashboards/data/unit-preferences';
import { useSelector } from '@tanstack/react-store';
import { api } from '../../cloud/convex/_generated/api.js';
import { cloudClient } from '@/cloud/deployment';
import { cloudAccountStore } from '@/cloud/session';
import { toastManager } from '@/components/toast';
import { localeUnits } from '@/preferred-units';
import { usePreferredUnits, updateSettings } from '@/settings';

const labels = {
	distance: 'Distance',
	linearVelocity: 'Linear velocity',
	angle: 'Angle',
	angularVelocity: 'Angular velocity',
	temperature: 'Temperature',
} satisfies Record<keyof UnitPreferences, string>;

export function UnitSettings() {
	const account = useSelector(cloudAccountStore);
	const units = usePreferredUnits();
	function change(key: keyof UnitPreferences, value: string | null) {
		if (!account) {
			updateSettings({ units: setPreferredUnit(units, key, value) });
			return;
		}
		if (!account.id) {
			return;
		}
		void cloudClient
			.mutation(
				api.users.setUnits,
				{ userId: account.id, key, value },
				{
					optimisticUpdate(store, { userId }) {
						const current = store.getQuery(api.users.getCurrent, {});
						if (current?.id === userId) {
							store.setQuery(
								api.users.getCurrent,
								{},
								{ ...current, units: setPreferredUnit(current.units, key, value) },
							);
						}
					},
				},
			)
			.catch(() => toastManager.add({ type: 'error', title: 'Couldn’t save preferred units to Cloud' }));
	}
	return (
		<>
			{unitKeys.options.map((key) => (
				<Selector
					key={key}
					label={labels[key]}
					width={240}
					isReadOnly={account !== null && !account.id}
					options={[
						{ value: 'auto', label: `Automatic (${localeUnits[key]})` },
						...unitChoices[key].options.map((value) => ({
							value,
							label: value === 'logged' ? 'As logged' : value,
						})),
					]}
					value={units[key] ?? 'auto'}
					onChange={(value) => change(key, value === 'auto' ? null : value)}
				/>
			))}
		</>
	);
}
