import { Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import { CanvasTexture, ConeGeometry, DoubleSide, Quaternion, Shape, Vector3 } from 'three';
import { type Drawing, type ShapePress, hasOverlays, useFieldOverlays } from '@/widgets/field/overlays';
import type { FieldCoordinates, FieldSize } from '@/widgets/field/geometry';
import type { FieldPoint, FieldShape } from '../../../packages/extension-sdk/src/protocol';
import { coordinatesMatrix, floorOffset } from './field-poses';
import { areaFill, circleSegments, unitCircle, unitDot } from './field-shapes';
import { OverlayModel } from './overlay-model';
import { seeThrough } from './see-through';
import { useThemeColor } from './theme';

const arrowhead = new ConeGeometry(0.11, 0.24, 16);
const arrowAxis = new Vector3(0, 1, 0);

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
				<mesh geometry={unitDot} position={xyz(shape.center)} scale={2 * (shape.radius ?? 0.1)}>
					<meshBasicMaterial {...material} />
				</mesh>
			);
		case 'circle': {
			const radius = shape.radius ?? 0.5;
			return (
				<group position={xyz(shape.center)}>
					<mesh geometry={unitCircle} scale={radius}>
						<meshBasicMaterial {...areaFill(color, opacity)} />
					</mesh>
					<mesh>
						<ringGeometry args={[Math.max(0, radius - 0.025), radius + 0.025, circleSegments]} />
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
							geometry={arrowhead}
							position={to.clone().addScaledVector(direction, -0.12)}
							quaternion={new Quaternion().setFromUnitVectors(arrowAxis, direction)}
						>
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
						<meshBasicMaterial {...areaFill(color, opacity)} />
					</mesh>
				</>
			);
		}
		default:
			return null;
	}
}
function OverlayShape({
	drawing,
	accent,
	interactive,
	press,
}: {
	drawing: Drawing;
	press: ShapePress;
	accent: string;
	interactive: boolean;
}) {
	const element = useThree((state) => state.gl.domElement);
	const { shape, target, extensionId } = drawing;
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
			onPointerDown={
				interactive && target
					? (event) => {
							if (event.button === 0 && event.isPrimary) {
								event.stopPropagation();
								if (target.drag) {
									element.setPointerCapture(event.pointerId);
								}
								press(event.nativeEvent, target, event.point);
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

type OverlaysProps = {
	value: string | undefined;
	time: number | undefined;
	size: FieldSize;
	coordinates: FieldCoordinates;
	interactive: boolean;
	press: ShapePress;
};

export function Overlays3d(props: OverlaysProps) {
	return hasOverlays(props.value) ? <SelectedOverlays {...props} /> : null;
}

function SelectedOverlays({ value, time, size, coordinates, interactive, press }: OverlaysProps) {
	const drawings = useFieldOverlays(value, time);
	const accent = useThemeColor('var(--color-accent)');
	return (
		<group matrix={coordinatesMatrix(coordinates, size)} matrixAutoUpdate={false}>
			{drawings.map((drawing) => (
				<OverlayShape key={drawing.key} drawing={drawing} accent={accent} press={press} interactive={interactive} />
			))}
		</group>
	);
}
