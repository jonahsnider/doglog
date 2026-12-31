import { useFieldOverlays } from './overlays';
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
			const points = shape.points.map(({ x, y }) => `${x},${y}`).join(' ');
			return shape.type === 'polygon' ? (
				<polygon points={points} fill="currentColor" fillOpacity={0.2} />
			) : (
				<polyline points={points} />
			);
		}
		case 'arrow':
		case 'line': {
			const { from, to } = shape;
			const angle = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
			return (
				<>
					<line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
					{shape.type === 'arrow' && (
						<path transform={`translate(${to.x} ${to.y}) rotate(${angle})`} d="M-.24 -.12 L0 0 L-.24 .12" />
					)}
				</>
			);
		}
		case 'text':
			return (
				<text
					transform={`translate(${shape.position.x} ${shape.position.y}) rotate(${(-labelAngle * 180) / Math.PI}) scale(1 -1)`}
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
				<g
					transform={`translate(${shape.position.x} ${shape.position.y}) rotate(${((shape.yaw ?? 0) * 180) / Math.PI})`}
				>
					<rect x={-0.26} y={-0.2} width={0.52} height={0.4} fill="currentColor" fillOpacity={0.35} />
					<path d="M0 0 H.44 M.3 -.1 L.44 0 L.3 .1" />
				</g>
			);
		default:
			return null;
	}
}
export function Overlays2d({
	value,
	time,
	labelAngle,
	interactive,
}: {
	value: string | undefined;
	time: number | undefined;
	labelAngle: number;
	interactive: boolean;
}) {
	return useFieldOverlays(value, time).map(({ key, shape, click }) => (
		<g
			key={key}
			color={shape.color ?? 'var(--color-accent)'}
			stroke="currentColor"
			strokeWidth={0.05}
			fill="none"
			opacity={shape.opacity}
			pointerEvents={interactive && (click || shape.description !== undefined) ? 'visiblePainted' : 'none'}
			cursor={click ? 'pointer' : undefined}
			onPointerDown={
				interactive && click
					? (event) => {
							if (event.button === 0) {
								event.stopPropagation();
							}
						}
					: undefined
			}
			onClick={interactive ? click : undefined}
		>
			{shape.description !== undefined && <title>{shape.description}</title>}
			{geometry(shape, labelAngle)}
		</g>
	));
}
