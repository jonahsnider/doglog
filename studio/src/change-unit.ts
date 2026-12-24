import {
	unitChoices,
	unitKeys,
	setPreferredUnit,
	type UnitPreferences,
} from '@doglog/dashboards/data/unit-preferences';
import { api } from '../../cloud/convex/_generated/api.js';
import { cloudClient } from '@/cloud/deployment';
import { cloudAccountStore } from '@/cloud/session';
import { localeUnits } from '@/preferred-units';
import { settingsStore, updateSettings } from '@/settings';

const labels = {
	distance: 'Distance',
	linearVelocity: 'Linear velocity',
	angle: 'Angle',
	angularVelocity: 'Angular velocity',
	temperature: 'Temperature',
} satisfies Record<keyof UnitPreferences, string>;

export const unitOptions = unitKeys.options.map((key) => ({
	key,
	label: labels[key],
	automatic: localeUnits[key],
	values: unitChoices[key].options,
}));

export async function changeUnit(key: keyof UnitPreferences, value: string | null) {
	const account = cloudAccountStore.get();
	if (!account) {
		updateSettings({ units: setPreferredUnit(settingsStore.get().units, key, value) });
		return;
	}
	if (!account.id) {
		return;
	}
	await cloudClient.mutation(
		api.users.setUnits,
		{ userId: account.id, key, value },
		{
			optimisticUpdate(store, { userId }) {
				const current = store.getQuery(api.users.getCurrent, {});
				if (current?.id === userId) {
					store.setQuery(api.users.getCurrent, {}, { ...current, units: setPreferredUnit(current.units, key, value) });
				}
			},
		},
	);
}
