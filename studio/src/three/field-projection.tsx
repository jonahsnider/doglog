import type { FieldSize } from '@/widgets/field/geometry';
import { useFrame, useThree } from '@react-three/fiber';
import { useState, useEffect } from 'react';
import { Matrix4, Raycaster, Vector2, Vector3 } from 'three';
import { surfacePoint } from './field-surface';

type ScreenPoint = { x: number; y: number };
type WorldPoint = ScreenPoint & { z: number };

export type FieldProjection = {
	project: (point: WorldPoint) => ScreenPoint | undefined;
	pick: (point: ScreenPoint) => WorldPoint | undefined;
};

function projectionState() {
	const raycaster = new Raycaster();
	raycaster.firstHitOnly = true;
	return {
		world: new Matrix4(),
		projection: new Matrix4(),
		size: new Vector2(),
		raycaster,
		ndc: new Vector2(),
		position: new Vector3(),
	};
}

export function FieldProjector({
	onChange,
	size,
}: {
	size: FieldSize;
	onChange: (projection: FieldProjection) => void;
}) {
	const [last] = useState(projectionState);
	const invalidate = useThree((state) => state.invalidate);
	// Mounting a tool alone doesn't move the camera or schedule a frame.
	useEffect(() => {
		invalidate();
	}, [invalidate]);

	useFrame(({ camera, scene, size: { width, height } }) => {
		camera.updateMatrixWorld();

		if (
			last.size.x === width &&
			last.size.y === height &&
			last.world.equals(camera.matrixWorld) &&
			last.projection.equals(camera.projectionMatrix)
		) {
			return;
		}

		last.world.copy(camera.matrixWorld);
		last.projection.copy(camera.projectionMatrix);
		last.size.set(width, height);
		const { raycaster, ndc, position } = last;

		onChange({
			project(point) {
				position.copy(point).applyMatrix4(camera.matrixWorldInverse);
				if (position.z >= 0) {
					return undefined;
				}
				const { x, y } = position.applyMatrix4(camera.projectionMatrix);
				return { x: ((x + 1) / 2) * width, y: ((1 - y) / 2) * height };
			},
			pick(point) {
				raycaster.setFromCamera(ndc.set((point.x / width) * 2 - 1, 1 - (point.y / height) * 2), camera);
				return surfacePoint(scene, raycaster, size);
			},
		});
	});
	return null;
}
