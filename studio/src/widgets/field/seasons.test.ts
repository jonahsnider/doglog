import { fieldRoles, isGamePiece } from '@doglog/dashboards/widgets/field/roles';
import { fieldRoleChoices } from '@/widgets/field/game-pieces';
import { expect, test } from 'vite-plus/test';
import { currentSeason, extensionSeason, extensionSeasons, fieldSeason, fieldSeasons } from '@/widgets/field/seasons';
import { optionValues } from '@doglog/dashboards/widgets/options';
import { widgetDefinitions } from '@doglog/dashboards/widgets/definitions';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

// The Season option's choices are listed by hand, since `widget-info.ts` loads without Vite
test('Season choices are the seasons with fields, defaulting to the newest', () => {
	const { choices, default: initial } = widgetOptions.field.season;
	expect(choices.map(({ id }) => id)).toEqual(fieldSeasons.map(({ year }) => String(year)));
	expect(initial).toBe(String(currentSeason.year));
});

test('changing fields keeps the selected piece until another role is picked', () => {
	const roles = fieldRoles({ name: '/Pieces', type: 'struct:Pose3d[]', kind: 'struct[]', metadata: {} });
	const choices = (season: string, picked: string) =>
		fieldRoleChoices({ roles, role: roles.find(({ id }) => id === picked) }, season)
			.map(({ id }) => id)
			.filter((id) => isGamePiece(id));
	expect(choices('2025', 'points')).toEqual(['coral', 'algae']);
	expect(choices('2026', 'coral')).toEqual(['fuel', 'coral']);
	expect(choices('2026', 'fuel')).toEqual(['fuel']);
	expect(choices('2024', 'points')).toEqual(['note']);
	expect(choices('2023', 'points')).toEqual(['cone', 'cube']);
});

test("a picked season Studio doesn't have stays picked instead of becoming another one", () => {
	for (const season of ['2031', 'team:2019']) {
		const widget = { type: 'field', config: { options: { season } } };
		expect(optionValues(widgetDefinitions.field, widget, [])['season']).toBe(season);
		expect(fieldSeason(season)).toBeUndefined();
	}
});

test("an extension's field is found by its extension's ID and its own", () => {
	const files = { revision: '1', read: () => Promise.reject(new Error('unused')), report: () => {} };
	const field = extensionSeason('team', { id: '2019', name: '2019 Deep Space', length: 16.46, width: 8.23 }, files);
	const before = extensionSeasons.get();
	extensionSeasons.set([field]);
	try {
		expect(fieldSeason('team:2019')).toBe(field);
		expect(fieldSeason('2019')).toBeUndefined();
	} finally {
		extensionSeasons.set(before);
	}
});
