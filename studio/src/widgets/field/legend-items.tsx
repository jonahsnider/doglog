import { iconStyles } from '../../components/icon.stylex';
import { Icon } from '@astryxdesign/core/Icon';
import { useState } from 'react';
import BoxesIcon from 'lucide-react/icons/boxes';
import SplineIcon from 'lucide-react/icons/spline';
import type { Mechanism } from '@/data/mechanism';
import { isListedBinding, listedOwner } from '@doglog/dashboards/widgets/config-bindings';
import { fieldRobot, isRobotBinding } from '@/widgets/field/robots';
import { LegendToggle } from '@/widgets/legend/legend-toggle';
import { is3dRole } from '@doglog/dashboards/widgets/field/roles';
import type { LegendItem } from '@/widgets/legend/legend';
import { bindingColor } from '@/widgets/series-color';
import type { WidgetBinding } from '@/widgets/widget-type';

// Like the robot widget's legend, parts and mechanisms aren't drawn in the binding's color
const mechanismIcon = <Icon icon={SplineIcon} size="sm" xstyle={iconStyles.inline} />;
const partsIcon = <Icon icon={BoxesIcon} size="sm" xstyle={iconStyles.inline} />;

/** A field robot's parts listed under its row in 3D, see `configBindings()` */
type PartGroups = {
	/** IDs of the robots whose parts are shown */
	readonly expanded: ReadonlySet<string>;
	readonly toggle: (robotId: string) => void;
};

/**
 * The bindings in the order the legend lists them, with each robot's listed parts after it, only while it's expanded.
 * In 2D, parts listed from robot configs aren't listed, since they aren't drawn.
 */
function listedOrder(bindings: readonly WidgetBinding[], groups: PartGroups | undefined) {
	const listed: { binding: WidgetBinding; parts: number; nested: boolean }[] = [];
	for (const binding of bindings.filter(({ id }) => !isListedBinding(id))) {
		const parts = groups ? bindings.filter(({ id }) => listedOwner(id) === binding.id) : [];
		listed.push({ binding, parts: parts.length, nested: false });
		if (groups?.expanded.has(binding.id) === true) {
			listed.push(...parts.map((part) => ({ binding: part, parts: 0, nested: true })));
		}
	}
	return listed;
}

/** Which robots' parts are listed under them in the legend, collapsed by default */
export function usePartGroups(): PartGroups {
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
	const toggle = (id: string) =>
		setExpanded((current) => {
			const next = new Set(current);
			if (!next.delete(id)) {
				next.add(id);
			}
			return next;
		});
	return { expanded, toggle };
}

/**
 * The field's legend in either view. In 3D, robots and ghosts show the robot they're drawn as, which can be picked
 * from any pose's role, and how the camera follows them. 3D roles are marked "3D only" in 2D, and `notes` adds others,
 * ex. a robot that isn't added on this device.
 */
export function fieldLegendItems(
	bindings: readonly WidgetBinding[],
	{
		view,
		time,
		mechanisms,
		notes,
		followed,
		robot = '',
		partGroups,
	}: {
		view: '2d' | '3d';
		time: number | undefined;
		/** Samples change in place, so React Compiler needs this to check again which bindings have a value */
		dataVersion: number;
		mechanisms: ReadonlyMap<string, Mechanism | undefined>;
		notes?: ReadonlyMap<string, string>;
		/** The binding the camera follows and how, see `FollowPicker`. Robots can be followed when it's set or `null`. */
		followed?: { id: string; key: string } | null | undefined;
		/** The widget's `robot` option, what robots and ghosts are drawn as in 3D without a pick */
		robot?: string;
		/** Groups each robot's parts under it, in 3D */
		partGroups?: PartGroups;
	},
): LegendItem[] {
	const items: LegendItem[] = [];
	for (const { binding, parts, nested } of listedOrder(bindings, partGroups)) {
		const index = bindings.indexOf(binding);
		// Parts listed from robot configs are 3D only even when their entry isn't in the log, so they don't have a role
		const only3d = is3dRole(binding.role?.id) || isListedBinding(binding.id);
		const mechanism = binding.entry?.kind === 'mechanism2d';
		const value = mechanism
			? mechanisms.get(binding.name)
			: binding.entry && time !== undefined
				? binding.entry.samples.valueAt(time)
				: undefined;
		const note = view === '2d' && only3d && binding.entry !== undefined ? '3D only' : notes?.get(binding.id);
		items.push({
			binding,
			color: bindingColor(binding, index),
			...(only3d && binding.role?.id !== 'camera' && { icon: mechanism ? mechanismIcon : partsIcon }),
			...(view === '3d' &&
				binding.roles.some((role) => role.id === 'robot') && { robot: fieldRobot(binding, bindings, robot) }),
			...(followed !== undefined &&
				isRobotBinding(binding) && { follow: followed?.id === binding.id ? followed.key : 'off' }),
			dimmed: value === undefined,
			nested,
			controls:
				partGroups !== undefined && parts > 0 ? (
					<LegendToggle
						label={parts === 1 ? '1 part' : `${parts} parts`}
						open={partGroups.expanded.has(binding.id)}
						onToggle={() => partGroups.toggle(binding.id)}
					/>
				) : undefined,
			...(note !== undefined && { note }),
		});
	}
	return items;
}
