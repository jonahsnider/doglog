import { Icon } from '@astryxdesign/core/Icon';
import { DropdownMenuCheckboxItem, DropdownMenuDivider, DropdownMenuGroup } from '@astryxdesign/core/DropdownMenu';
import { Tooltip } from '@astryxdesign/core/Tooltip';
import * as stylex from '@stylexjs/stylex';
import VideoIcon from 'lucide-react/icons/video';
import { use, useState } from 'react';
import { type DriverStation, driverStationKey, driverStationLabel } from '@/widgets/field/driver-stations';
import { dataVars } from '@astryxdesign/core/theme/dataTokens.stylex';
import { spacingVars } from '@astryxdesign/core/theme/tokens.stylex';
import { FollowContext, type FollowControls } from '@/widgets/legend/follow-context';
import { LegendMenu } from '@/widgets/legend/legend-menu';
import type { WidgetBinding } from '@/widgets/widget-type';

const styles = stylex.create({
	grid: {
		display: 'grid',
		gridTemplateColumns: 'repeat(2, 1fr)',
		gap: spacingVars['--spacing-1'],
		padding: spacingVars['--spacing-1'],
	},
	vertical: { gridTemplateColumns: 'repeat(3, 1fr)' },
	blue: { boxShadow: `inset 0 0 0 1px ${dataVars['--color-data-categorical-blue']}` },
	red: { boxShadow: `inset 0 0 0 1px ${dataVars['--color-data-categorical-red']}` },
	following: { fill: 'currentColor' },
});

/**
 * Picks how the camera follows a robot or ghost. `follow` is `robot` while the camera moves with it, a driver
 * station's key while it follows from there, and `off` otherwise.
 */
export function FollowPicker({ binding, follow }: { binding: WidgetBinding; follow: string }) {
	const controls = use(FollowContext);
	// Read when the menu opens, instead of at every cursor move
	const [robotStation, setRobotStation] = useState<DriverStation>();
	const following = follow !== 'off';
	return (
		<Tooltip content={following ? 'Following with the camera' : 'Follow with the camera'}>
			<LegendMenu
				hasChevron={false}
				label={`Follow ${binding.name}`}
				isActive={following}
				isDisabled={binding.hidden}
				onOpenChange={(open) => {
					if (open) {
						setRobotStation(controls?.robotStation());
					}
				}}
				trigger={<Icon icon={VideoIcon} size="sm" xstyle={following && styles.following} />}
			>
				{controls && (
					<FollowOptions controls={controls} bindingId={binding.id} follow={follow} robotStation={robotStation} />
				)}
			</LegendMenu>
		</Tooltip>
	);
}

function moveStationFocus(event: React.KeyboardEvent<HTMLElement>, index: number, columns: number) {
	const column = index % columns;
	const offsets: Record<string, number | undefined> = {
		ArrowRight: column < columns - 1 ? 1 : undefined,
		ArrowLeft: column > 0 ? -1 : undefined,
		ArrowDown: columns,
		ArrowUp: -columns,
	};
	const offset = offsets[event.key];
	if (offset === undefined) {
		return;
	}
	const cell = event.currentTarget.parentElement?.children[index + offset];
	if (cell instanceof HTMLElement) {
		event.preventDefault();
		event.stopPropagation();
		cell.focus();
	}
}

export function FollowOptions({
	controls,
	bindingId,
	follow,
	robotStation,
}: {
	controls: FollowControls;
	bindingId: string;
	follow: string;
	robotStation: DriverStation | undefined;
}) {
	const { columns, stations } = controls.stationGrid();
	// Unchecking the current choice stops following
	const pick = (station: DriverStation | undefined) => (checked: boolean) => {
		if (checked) {
			controls.follow(bindingId, station);
		} else {
			controls.stop();
		}
	};
	return (
		<>
			<DropdownMenuCheckboxItem label="Follow" value={follow === 'robot'} onChange={pick(undefined)} hasCloseOnSelect />
			{follow === 'robot' && (
				<DropdownMenuCheckboxItem
					label="Follow rotation"
					value={controls.rotation}
					onChange={controls.setRotation}
					hasCloseOnSelect
				/>
			)}
			<DropdownMenuDivider />
			<DropdownMenuGroup title="From driver station">
				<div {...stylex.props(styles.grid, columns === 3 && styles.vertical)}>
					{stations.map((station, index) => (
						<DropdownMenuCheckboxItem
							key={driverStationKey(station)}
							xstyle={styles[station.alliance]}
							onKeyDown={(event) => moveStationFocus(event, index, columns)}
							label={driverStationLabel(station)}
							description={
								robotStation && driverStationKey(robotStation) === driverStationKey(station) ? 'From FMS' : undefined
							}
							value={follow === driverStationKey(station)}
							onChange={pick(station)}
							hasCloseOnSelect
						/>
					))}
				</div>
			</DropdownMenuGroup>
		</>
	);
}
