import { useState, useEffect } from 'react';
import { fieldView, saveFieldView } from './saved-view';
import type { MenuEntry } from '@/components/app-context-menu';
import { getEntry } from '@/data/data-store';
import type { FieldDrawingProps } from '@/three/field-drawings';
import type { FieldCoordinates } from '@/widgets/field/geometry';
import { driverEye, robotPosition } from '@/three/field-poses';
import { getCursorTime } from '@/timeline/timeline';
import {
	type DriverStation,
	driverStationKey,
	driverStationLabel,
	driverStations,
} from '@/widgets/field/driver-stations';
import type { FieldSeason } from '@/widgets/field/seasons';
import { isRobotBinding } from '@/widgets/field/robots';
import type { FollowControls } from '@/widgets/legend/follow-context';
import type { WidgetBinding, WidgetProps } from '@/widgets/widget-type';

/**
 * The robot's driver station at `time`, from NetworkTables' FMSInfo, which the Driver Station publishes with or without
 * a field
 */
function robotDriverStation(time: number | undefined): DriverStation | undefined {
	if (time === undefined) {
		return undefined;
	}
	const red = getEntry('/FMSInfo/IsRedAlliance')?.samples.valueAt(time);
	const number = getEntry('/FMSInfo/StationNumber')?.samples.valueAt(time);
	return typeof red === 'boolean' && (number === 1 || number === 2 || number === 3)
		? { alliance: red ? 'red' : 'blue', number }
		: undefined;
}

/** The robot binding the camera follows, moving with it or from a driver station */
type Follow = { id: string; from?: DriverStation };

export function useRobotFollow(
	paneId: string,
	bindings: WidgetProps['bindings'],
	coordinates: FieldCoordinates,
	season: FieldSeason,
	cameraMatched: boolean,
	time: number | undefined,
) {
	const [follow, setFollow] = useState<Follow | undefined>(() => fieldView(paneId).follow);
	useEffect(() => {
		saveFieldView(paneId, { follow });
	}, [paneId, follow]);
	const stopFollowing = () => setFollow(undefined);
	// A saved binding has no role until its log or live source connects.
	const followed = bindings.find(
		(binding) =>
			binding.id === follow?.id && !binding.hidden && (binding.entry === undefined || isRobotBinding(binding)),
	);
	// Following stops when the binding is hidden or removed, or the camera is matched to video.
	if (follow !== undefined && (followed === undefined || cameraMatched)) {
		setFollow(undefined);
	}
	const from = follow?.from;
	const followMenuItems = (binding: WidgetBinding | undefined): MenuEntry[] => {
		// Hidden robots can't be followed
		if (cameraMatched || !binding || binding.hidden || !isRobotBinding(binding)) {
			return [];
		}
		const current = follow?.id === binding.id ? (follow.from ? driverStationKey(follow.from) : 'robot') : undefined;
		const followFrom = (station?: DriverStation) => setFollow({ id: binding.id, ...(station && { from: station }) });
		const robotStation = robotDriverStation(time);
		const robotKey = robotStation && driverStationKey(robotStation);
		return [
			'separator',
			...(current === undefined ? [] : [{ label: 'Stop following', onSelect: stopFollowing }]),
			{
				label: 'Follow',
				items: [
					{ label: 'Follow', checked: current === 'robot', closeOnClick: true, onCheckedChange: () => followFrom() },
					'separator',
					...driverStations.map((station) => ({
						label: `From ${driverStationLabel(station)}${driverStationKey(station) === robotKey ? ' (FMS)' : ''}`,
						checked: current === driverStationKey(station),
						closeOnClick: true,
						onCheckedChange: () => followFrom(station),
					})),
				],
			},
		];
	};
	/** For the legend's follow pickers, see `FollowContext` */
	const controls: FollowControls = {
		follow: (id, station) => setFollow({ id, ...(station && { from: station }) }),
		stop: stopFollowing,
		// Reads the cursor when called, so the controls and the legend's pickers don't change at every cursor move
		robotStation: () => robotDriverStation(getCursorTime()),
	};
	if (followed === undefined) {
		// Robots can't be followed while the camera is matched to video
		return { controls, legend: cameraMatched ? undefined : null, stopFollowing, followMenuItems };
	}
	return {
		controls,
		/** What the legend shows the camera follows, see `fieldLegendItems()` */
		legend: { id: followed.id, key: from ? driverStationKey(from) : 'robot' },
		// Samples can change without the cursor moving. Aim at the same pose we draw.
		followTarget: (drawings: readonly FieldDrawingProps[]) => {
			const value = drawings.find(({ binding }) => binding.id === followed.id)?.value;
			return {
				id: followed.id,
				position: value === undefined ? undefined : robotPosition(value, coordinates, season),
				from: from && driverEye(from, season),
			};
		},
		followed: {
			name: followed.name,
			names: bindings.flatMap((binding) => (isRobotBinding(binding) ? [binding.name] : [])),
			details: [
				followed.roleLabel === undefined ? undefined : `(${followed.roleLabel})`,
				from && `from ${driverStationLabel(from)}`,
			]
				.filter(Boolean)
				.join(' '),
		},
		stopFollowing,
		followMenuItems,
	};
}
