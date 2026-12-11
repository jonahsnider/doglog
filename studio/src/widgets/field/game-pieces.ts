import { isGamePiece } from '@doglog/dashboards/widgets/field/roles';
import type { WidgetBinding } from '@/widgets/widget-type';

// Dimensions in meters, based on the staged pieces in the field models.
export const pieces = {
	fuel: { season: '2026', color: '#facb43', radius: 0.0735, height: 0.147 },
	algae: { season: '2025', color: '#43b1a4', radius: 0.206, height: 0.412 },
	note: { season: '2024', color: '#e87108', radius: 0.151, tube: 0.025, height: 0.05 },
	coral: { season: '2025', color: '#ffffff', length: 0.302, radius: 0.057, height: 0.114 },
	cone: { season: '2023', color: '#ffd607', width: 0.213, height: 0.325 },
	cube: { season: '2023', color: '#800080', width: 0.241, height: 0.241 },
};

// Filter after resolving the selection so changing fields never replaces a saved piece.
export function fieldRoleChoices(binding: Pick<WidgetBinding, 'roles' | 'role'>, season: string | undefined) {
	return binding.roles.filter(({ id }) => !isGamePiece(id) || pieces[id].season === season || id === binding.role?.id);
}
