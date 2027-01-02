import { placeAt, svgPoints } from './geometry';
import { hasOverlays, useFieldOverlays, type ShapePress } from './overlays';
import type { FieldShape } from '../../../../packages/extension-sdk/src/protocol';

function geometry(shape: FieldShape, labelAngle: number) {
	switch (shape.type) {
		case 'point':
		case 'circle':
			return (
				<circle
					cx={shape.center.x}
					cy={shape.center.y}
					r={shape.radius ?? (shape.type === 'circle' ? 0.5 : 0.1)}
					fill="currentColor"
					fillOpacity={shape.type === 'circle' ? 0.2 : 1}
				/>
			);
		case 'path':
		case 'polygon': {
			const points = svgPoints(shape.points);
			return shape.type === 'polygon' ? (
				<polygon points={points} fill="currentColor" fillOpacity={0.2} />
			) : (
				<polyline points={points} />
			);
		}
		case 'arrow':
		case 'line': {
			const { from, to } = shape;
			return (
				<>
					<line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
					{shape.type === 'arrow' && (
						<path transform={placeAt(to, Math.atan2(to.y - from.y, to.x - from.x))} d="M-.24 -.12 L0 0 L-.24 .12" />
					)}
				</>
			);
		}
		case 'text':
			return (
				<text
					transform={`${placeAt(shape.position, -labelAngle)} scale(1 -1)`}
					textAnchor="middle"
					dominantBaseline="middle"
					fill="currentColor"
					stroke="none"
					fontSize={0.32}
				>
					{shape.text}
				</text>
			);
		case 'model':
			return (
				<g transform={placeAt(shape.position, shape.yaw)}>
					<rect x={-0.26} y={-0.2} width={0.52} height={0.4} fill="currentColor" fillOpacity={0.35} />
					<path d="M0 0 H.44 M.3 -.1 L.44 0 L.3 .1" />
				</g>
			);
		default:
			return null;
	}
}

type OverlaysProps = {
	value: string | undefined;
	time: number | undefined;
	labelAngle: number;
	interactive: boolean;
	press: ShapePress;
};

export function Overlays2d(props: OverlaysProps) {
	return hasOverlays(props.value) ? <SelectedOverlays {...props} /> : null;
}

function SelectedOverlays({ value, time, labelAngle, interactive, press }: OverlaysProps) {
	return useFieldOverlays(value, time).map(({ key, shape, target }) => (
		<g
			key={key}
			color={shape.color ?? 'var(--color-accent)'}
			stroke="currentColor"
			strokeWidth={0.05}
			fill="none"
			opacity={shape.opacity}
			pointerEvents={interactive && (target || shape.description !== undefined) ? 'visiblePainted' : 'none'}
			cursor={target ? 'pointer' : undefined}
			onPointerDown={
				interactive && target
					? (event) => {
							if (event.button === 0) {
								event.stopPropagation();
								event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId);
								press(event.nativeEvent, target);
							}
						}
					: undefined
			}
		>
			{shape.description !== undefined && <title>{shape.description}</title>}
			{geometry(shape, labelAngle)}
		</g>
	));
}
