import { expect, test } from 'vite-plus/test';
import { currentSeason, fieldSeasons } from '@/widgets/field/seasons';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

// The Season option's choices are listed by hand, since `widget-info.ts` loads without Vite
test('Season choices are the seasons with fields, defaulting to the newest', () => {
	const { choices, default: initial } = widgetOptions.field.season;
	expect(choices.map(({ id }) => id)).toEqual(fieldSeasons.map(({ year }) => String(year)));
	expect(initial).toBe(String(currentSeason.year));
});
