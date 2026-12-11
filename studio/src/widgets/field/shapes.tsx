// SVG shapes for the field widget, drawn in field meters with +Y up
import type { GamePiece } from '@doglog/dashboards/widgets/field/roles';
import { pieces } from '@/widgets/field/game-pieces';
import { useRobotDimensions } from '@/three/robot-projects';
import { type Pose, readShape } from '@/widgets/field/data';
import { pointMarker, strokeWidth, toDegrees } from '@/widgets/field/geometry';

/** Drawn a little thicker than real bumpers so they read at small sizes */
const bumperWidth = 0.1;
const { diameter, outlineWidth, shaftRadius, shaftLength, arrowheadRadius, arrowLength } = pointMarker;
const markerRadius = diameter * (0.5 - outlineWidth);

/**
 * A robot like AdvantageScope draws one: bumpers in the entry's color around a dark body, with a white arrow toward its
 * front, the size of `robot`'s dimensions. Everything is sized in meters, so the robot keeps its look at any zoom.
 */
export function Robot({
	pose,
	color,
	robot,
	ghost = false,
}: {
	pose: Pose;
	color: string;
	robot: string;
	ghost?: boolean;
}) {
	const { length, width } = useRobotDimensions(robot);
	return (
		<g
			transform={`translate(${pose.x} ${pose.y}) rotate(${toDegrees(pose.heading ?? 0)})`}
			opacity={ghost ? 0.35 : undefined}
		>
			<rect x={-length / 2} y={-width / 2} width={length} height={width} rx={0.06} fill={color} />
			<rect
				x={-length / 2 + bumperWidth}
				y={-width / 2 + bumperWidth}
				width={length - bumperWidth * 2}
				height={width - bumperWidth * 2}
				fill="#222"
			/>
			<path
				d="M -0.2 0 L 0.2 0 M 0.08 0.12 L 0.2 0 L 0.08 -0.12"
				fill="none"
				stroke="white"
				strokeWidth={0.05}
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</g>
	);
}

export function Markers({ poses, color, outline }: { poses: Pose[]; color: string; outline: string }) {
	const path = poses
		.map(({ x, y, heading }) => {
			const dot = `M ${x + markerRadius} ${y} A ${markerRadius} ${markerRadius} 0 1 0 ${x - markerRadius} ${y} A ${markerRadius} ${markerRadius} 0 1 0 ${x + markerRadius} ${y} Z`;
			if (heading === undefined) {
				return dot;
			}
			const cos = Math.cos(heading) * diameter;
			const sin = Math.sin(heading) * diameter;
			const at = (along: number, across: number) =>
				`${x + along * cos - across * sin} ${y + along * sin + across * cos}`;
			// Wind both subpaths the same way so the fill covers the overlap, including the stroke at the join.
			return `${dot} M ${at(0, shaftRadius)} L ${at(shaftLength, shaftRadius)} ${at(shaftLength, arrowheadRadius)} ${at(arrowLength, 0)} ${at(shaftLength, -arrowheadRadius)} ${at(shaftLength, -shaftRadius)} ${at(0, -shaftRadius)} Z`;
		})
		.join(' ');
	return (
		<path
			d={path}
			fill={color}
			stroke={outline}
			strokeWidth={2 * outlineWidth * diameter}
			strokeLinejoin="round"
			paintOrder="stroke"
		/>
	);
}

/** Each Rectangle2d or Ellipse2d outlined over a light fill, rotated with its center */
export function Shapes({ values, color }: { values: readonly unknown[]; color: string }) {
	return (
		<>
			{values.map((value, index) => {
				const { kind, center, xRadius, yRadius } = readShape(value);
				const props = {
					fill: color,
					fillOpacity: 0.2,
					stroke: color,
					strokeWidth,
				} as const;
				return (
					// oxlint-disable-next-line react/no-array-index-key -- Shapes have no identity besides their position
					<g key={index} transform={`translate(${center.x} ${center.y}) rotate(${toDegrees(center.heading ?? 0)})`}>
						{kind === 'rectangle' ? (
							<rect x={-xRadius} y={-yRadius} width={xRadius * 2} height={yRadius * 2} {...props} />
						) : (
							<ellipse rx={xRadius} ry={yRadius} {...props} />
						)}
					</g>
				);
			})}
		</>
	);
}

export function Path({ poses, color }: { poses: Pose[]; color: string }) {
	return (
		<polyline
			points={poses.map((pose) => `${pose.x},${pose.y}`).join(' ')}
			fill="none"
			stroke={color}
			strokeWidth={strokeWidth}
			strokeLinejoin="round"
			strokeLinecap="round"
		/>
	);
}

export function Connections({ from, poses, color }: { from: Pose; poses: Pose[]; color: string }) {
	return (
		<path
			d={poses.map(({ x, y }) => `M ${from.x} ${from.y} L ${x} ${y}`).join(' ')}
			stroke={color}
			strokeWidth={strokeWidth}
			strokeLinecap="round"
		/>
	);
}

export function GamePieces({ poses, piece }: { poses: Pose[]; piece: GamePiece }) {
	const model = pieces[piece];
	let shape;
	if (piece === 'note') {
		shape = <circle r={pieces.note.radius} stroke={model.color} strokeWidth={2 * pieces.note.tube} fill="none" />;
	} else if (piece === 'coral') {
		const { length, radius } = pieces.coral;
		shape = <rect x={-length / 2} y={-radius} width={length} height={radius * 2} />;
	} else if ('width' in model) {
		const { width } = model;
		shape = (
			<>
				<rect x={-width / 2} y={-width / 2} width={width} height={width} rx={0.015} />
				{piece === 'cone' && <circle r={0.08} />}
			</>
		);
	} else {
		shape = <circle r={model.radius} />;
	}
	return (
		<g fill={model.color} stroke="#0005" strokeWidth={0.008}>
			{poses.map(({ x, y, heading }, index) => (
				// oxlint-disable-next-line react/no-array-index-key -- Array items don't have IDs
				<g key={index} transform={`translate(${x} ${y}) rotate(${toDegrees(heading ?? 0)})`}>
					{shape}
				</g>
			))}
		</g>
	);
}
