import * as z from 'zod';

export const unitChoices = {
	distance: z.enum(['logged', 'm', 'cm', 'mm', 'ft', 'in']),
	linearVelocity: z.enum(['logged', 'm/s', 'ft/s', 'in/s']),
	angle: z.enum(['logged', 'deg', 'rad', 'rot']),
	angularVelocity: z.enum(['logged', 'deg/s', 'rad/s', 'rpm', 'rps']),
	temperature: z.enum(['logged', '°C', '°F', 'K']),
};

export const unitPreferences = z.object(unitChoices).partial();
export type UnitPreferences = z.infer<typeof unitPreferences>;

export const unitKeys = unitPreferences.keyof();

export function setPreferredUnit(
	units: UnitPreferences,
	key: keyof UnitPreferences,
	value: string | null,
): UnitPreferences {
	if (value === null) {
		const next = { ...units };
		delete next[key];
		return next;
	}
	return { ...units, [key]: unitChoices[key].parse(value) };
}
