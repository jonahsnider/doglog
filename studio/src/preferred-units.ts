import type { Entry } from '@/data/data-store';
import { FieldEntry } from '@/data/field-entry';
import { parseUnit } from '@doglog/dashboards/data/units';
import { unitKeys, type UnitPreferences } from '@doglog/dashboards/data/unit-preferences';

export function defaultUnits(locale: string) {
	const us = new Intl.Locale(locale).maximize().region === 'US';
	return {
		distance: us ? 'ft' : 'm',
		linearVelocity: us ? 'ft/s' : 'm/s',
		temperature: us ? '°F' : '°C',
		angle: 'deg',
		angularVelocity: 'rpm',
	} satisfies Required<UnitPreferences>;
}

export const localeUnits = defaultUnits(Intl.DateTimeFormat().resolvedOptions().locale);

export function preferredTargets(preferences: UnitPreferences) {
	return unitKeys.options.flatMap((key) => {
		const target = preferences[key] ?? localeUnits[key];
		return target === 'logged' ? [] : [parseUnit(target)!];
	});
}

export function isPoseField(entry: Entry | undefined) {
	return entry instanceof FieldEntry && /^struct:Pose[23]d(?:\[\])?$/u.test(entry.root.type);
}
