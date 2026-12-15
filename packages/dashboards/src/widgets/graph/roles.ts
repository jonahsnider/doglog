import type { EntryInfo } from '../../data/entry-kind.ts';
import { inferUnit, sameDimension } from '../../data/units.ts';
import { widgetRoles } from '../widget-info.ts';
import type { RoleOption, WidgetBinding } from '../widget-definition.ts';

export type GraphSection = (typeof widgetRoles.graph)[keyof typeof widgetRoles.graph]['id'];

const { left, right, bands } = widgetRoles.graph;

export const schedulerType = 'proto:wpi.proto.ProtobufScheduler';
export function graphRoles(entry: EntryInfo): readonly RoleOption[] {
	if (entry.kind === 'number') {
		return [left, right, bands];
	}
	return entry.kind === 'boolean' || entry.kind === 'string' || entry.type === schedulerType ? [bands] : [];
}

export function graphSection(role: RoleOption | undefined): GraphSection {
	return role?.id === right.id || role?.id === bands.id ? role.id : left.id;
}

/** Numbers go on the right axis when they measure something else than the left axis, ex. amps beside meters per second */
export function inferGraphRole(
	roles: readonly RoleOption[],
	earlier: readonly WidgetBinding[],
	entry: EntryInfo,
): RoleOption | undefined {
	if (!roles.includes(right)) {
		return undefined;
	}
	const first = earlier.find((binding) => binding.entry !== undefined && graphSection(binding.role) === 'left')?.entry;
	const leftUnit = first && inferUnit(first);
	const unit = inferUnit(entry);
	return leftUnit && unit && !sameDimension(leftUnit, unit) ? right : left;
}
