import { fieldRoles, isGamePiece } from '@doglog/dashboards/widgets/field/roles';
import { fieldRoleChoices } from '@/widgets/field/game-pieces';
import { expect, test } from 'vite-plus/test';
import { currentSeason, fieldSeasons } from '@/widgets/field/seasons';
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
