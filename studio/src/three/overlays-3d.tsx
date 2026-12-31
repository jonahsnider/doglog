import { Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { CanvasTexture, DoubleSide, Quaternion, Shape, Vector3 } from 'three';
import { type Drawing, useFieldOverlays } from '@/widgets/field/overlays';
import type { FieldCoordinates, FieldSize } from '@/widgets/field/geometry';
import type { FieldPoint, FieldShape } from '../../../packages/extension-sdk/src/protocol';
import { centerCoordinates, identity, floorOffset } from './field-poses';
import { OverlayModel } from './overlay-model';
import { seeThrough } from './see-through';
import { useThemeColor } from './theme';

function xyz({ x, y, z }: FieldPoint) {
	return new Vector3(x, y, z ?? floorOffset);
}

function labelTexture(text: string) {
	const canvas = document.createElement('canvas');
	const context = canvas.getContext('2d')!;
	const font = 'bold 48px sans-serif';
	context.font = font;
	canvas.width = Math.min(4096, Math.ceil(context.measureText(text).width) + 8);
	canvas.height = 64;
	context.font = font;
	context.fillStyle = 'white';
	context.fillText(text, 4, 50, canvas.width - 8);
	return new CanvasTexture(canvas);
}

function Label({ text, color, opacity }: { text: string; color: string; opacity: number }) {
	const map = labelTexture(text);
	useEffect(() => () => map.dispose(), [map]);
	return (
		<sprite scale={[map.image.width / 160, 0.4, 1]}>
			<spriteMaterial map={map} color={color} transparent opacity={opacity} />
		</sprite>
	);
}

function geometry(shape: FieldShape, color: string, extensionId: string) {
	const opacity = shape.opacity ?? 1;
	const material = { color, ...seeThrough(opacity) };
	switch (shape.type) {
		case 'text':
			return (
				<group position={xyz(shape.position)}>
					<Label text={shape.text} color={color} opacity={opacity} />
				</group>
			);
		case 'model':
			return (
				<group
					position={xyz(shape.position)}
					rotation={[shape.roll ?? 0, shape.pitch ?? 0, shape.yaw ?? 0, 'ZYX']}
					scale={shape.scale ?? 1}
				>
					<OverlayModel key={shape.path} extensionId={extensionId} path={shape.path} opacity={opacity} />
				</group>
			);
		case 'point':
			return (
				<mesh position={xyz(shape.center)}>
					<sphereGeometry args={[shape.radius ?? 0.1, 16, 12]} />
					<meshBasicMaterial {...material} />
				</mesh>
			);
		case 'circle': {
			const radius = shape.radius ?? 0.5;
			return (
				<group position={xyz(shape.center)}>
					<mesh>
						<circleGeometry args={[radius, 64]} />
						<meshBasicMaterial color={color} side={DoubleSide} transparent opacity={0.2 * opacity} depthWrite={false} />
					</mesh>
					<mesh>
						<ringGeometry args={[Math.max(0, radius - 0.025), radius + 0.025, 64]} />
						<meshBasicMaterial {...material} side={DoubleSide} />
					</mesh>
				</group>
			);
		}
		case 'line':
		case 'arrow': {
			const from = xyz(shape.from);
			const to = xyz(shape.to);
			const direction = to.clone().sub(from).normalize();
			return (
				<>
					<Line points={[from, to]} lineWidth={4} {...material} />
					{shape.type === 'arrow' && (
						<mesh
							position={to.clone().addScaledVector(direction, -0.12)}
							quaternion={new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), direction)}
						>
							<coneGeometry args={[0.11, 0.24, 16]} />
							<meshBasicMaterial {...material} />
						</mesh>
					)}
				</>
			);
		}
		case 'path':
		case 'polygon': {
			const points = shape.points.map(xyz);
			if (shape.type === 'path') {
				return <Line points={points} lineWidth={4} {...material} />;
			}
			const start = points[0]!;
			const polygon = new Shape();
			polygon.moveTo(start.x, start.y);
			for (const point of points.slice(1)) {
				polygon.lineTo(point.x, point.y);
			}
			return (
				<>
					<Line points={[...points, start]} lineWidth={3} {...material} />
					<mesh position-z={start.z}>
						<shapeGeometry args={[polygon]} />
						<meshBasicMaterial side={DoubleSide} color={color} transparent opacity={0.2 * opacity} depthWrite={false} />
					</mesh>
				</>
			);
		}
		default:
			return null;
	}
}
function OverlayShape({ drawing, accent, interactive }: { drawing: Drawing; accent: string; interactive: boolean }) {
	const element = useThree((state) => state.gl.domElement);
	const { shape, click, extensionId } = drawing;
	const description = interactive ? shape.description : undefined;
	useEffect(
		() => () => {
			if (description !== undefined && element.title === description) {
				element.removeAttribute('title');
			}
		},
		[element, description],
	);
	return (
		<group
			onClick={
				interactive && click
					? (event) => {
							if (event.delta <= 3) {
								event.stopPropagation();
								click();
							}
						}
					: undefined
			}
			onPointerOver={
				description === undefined
					? undefined
					: (event) => {
							event.stopPropagation();
							element.setAttribute('title', description);
						}
			}
			onPointerOut={
				description === undefined
					? undefined
					: () => {
							element.removeAttribute('title');
						}
			}
		>
			{geometry(shape, shape.color ?? accent, extensionId)}
		</group>
	);
}

export function Overlays3d({
	value,
	time,
	size,
	coordinates,
	interactive,
}: {
	value: string | undefined;
	time: number | undefined;
	size: FieldSize;
	coordinates: FieldCoordinates;
	interactive: boolean;
}) {
	const drawings = useFieldOverlays(value, time);
	const accent = useThemeColor('var(--color-accent)');
	return (
		<group matrix={coordinates === 'center' ? centerCoordinates(size) : identity} matrixAutoUpdate={false}>
			{drawings.map((drawing) => (
				<OverlayShape key={drawing.key} drawing={drawing} accent={accent} interactive={interactive} />
			))}
		</group>
	);
}
