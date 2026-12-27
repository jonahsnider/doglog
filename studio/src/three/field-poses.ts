// Poses on the field in 3D, in field meters (+X toward red, +Y left from the blue driver stations, +Z up, from WPILib
// 2026's origin at the blue alliance wall)
import { isGamePiece } from '@doglog/dashboards/widgets/field/roles';
import { pieces } from '@/widgets/field/game-pieces';
import { Matrix4, Vector3 } from 'three';
import { numberField, structField } from '@/data/struct-fields';
import type { Value } from '@/data/samples';
import { poseMatrix } from '@/three/poses';
import { driverStations as stations, type DriverStation } from '@/widgets/field/driver-stations';
import type { FieldSeason } from '@/widgets/field/seasons';
import { orientedField, type FieldCoordinates, type FieldSize } from '@/widgets/field/geometry';

/** Drawings on the floor are lifted this many meters, so they don't flicker into the carpet */
export const floorOffset = 0.01;
/** Height lines start at on robots, about their center */
const robotCenterHeight = 0.15;
export const identity = new Matrix4();

/** WPILib 2027's coordinates are turned a half turn around the field's center from 2026's */
export function centerCoordinates({ length, width }: FieldSize): Matrix4 {
	return new Matrix4().makeTranslation(length / 2, width / 2, 0).multiply(new Matrix4().makeRotationZ(Math.PI));
}

export const items = (value: Value): readonly unknown[] => (Array.isArray(value) ? value : [value]);

/**
 * A pose's or translation's matrix in field meters: Pose3d as logged, Pose2d and translations turned by their heading,
 * if any, at the height of Translation3d
 */
export function fieldPoseMatrix(value: unknown, role?: string): Matrix4 {
	const matrix = poseMatrix(value);
	if (matrix) {
		return matrix;
	}
	const translation = structField(value, 'translation') ?? value;
	const rotation = structField(value, 'rotation');
	// A 2D position puts the piece on the carpet. A logged Z is always its center, even at zero.
	const height =
		isGamePiece(role) && structField(translation, 'z') === undefined
			? pieces[role].height / 2
			: numberField(translation, 'z');
	return new Matrix4()
		.makeRotationZ(rotation === undefined ? 0 : numberField(rotation, 'value'))
		.setPosition(numberField(translation, 'x'), numberField(translation, 'y'), height);
}

export const isPose = (value: unknown) => structField(value, 'rotation') !== undefined;

/** Where a robot is on the field, in the field's model's coordinates, ex. for the camera to follow it */
export function robotPosition(value: Value, coordinates: FieldCoordinates, size: FieldSize): Vector3 {
	return anchor(value, 'robot').applyMatrix4(coordinates === 'center' ? centerCoordinates(size) : identity);
}

/** Where a drawing's lines start and end: a point's center, or about the center of a robot */
export function anchor(value: unknown, role: string | undefined): Vector3 {
	const matrix = fieldPoseMatrix(value, role);
	const height = role === 'robot' || role === 'ghost' ? robotCenterHeight : 0;
	const position = new Vector3(0, 0, height).applyMatrix4(matrix);
	return lifted(position);
}

/** Lifts points on the floor a little, so lines along it don't flicker into the carpet */
export function lifted(position: Vector3): Vector3 {
	return position.z < floorOffset ? position.setZ(floorOffset) : position;
}

/** Where drivers' eyes are, this many meters behind the alliance wall and above the carpet */
const driverEyeDistance = 1;
const driverEyeHeight = 1.6;

/**
 * Where a driver at `station` sees the field from, in the field's model's coordinates. Red's stations mirror blue's or
 * are turned a half turn around the field's center, as the season's field is.
 */
export function driverEye(
	{ alliance, number }: DriverStation,
	{ length, width, driverStations, mirrored }: FieldSeason,
): Vector3 {
	const y = driverStations[number - 1]!;
	return alliance === 'blue'
		? new Vector3(-driverEyeDistance, y, driverEyeHeight)
		: new Vector3(length + driverEyeDistance, mirrored ? y : width - y, driverEyeHeight);
}

/** Order each alliance wall by its position in the widget's overhead view, then read the grid row by row. */
export function stationGrid(season: FieldSeason, orientation: string | undefined) {
	const view = orientedField(orientation, season);
	const ordered = stations
		.map((station) => ({ station, point: view.toSvg(driverEye(station, season)) }))
		.toSorted(({ point: a }, { point: b }) => (view.vertical ? a.y - b.y || a.x - b.x : a.x - b.x || a.y - b.y))
		.map((item) => item.station);
	return view.vertical
		? { columns: 3, stations: ordered }
		: { columns: 2, stations: [ordered[0]!, ordered[3]!, ordered[1]!, ordered[4]!, ordered[2]!, ordered[5]!] };
}
