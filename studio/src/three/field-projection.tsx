import { useFrame } from '@react-three/fiber';
import { useState } from 'react';
import { Matrix4, Material, type Mesh, Raycaster, Vector2, Vector3 } from 'three';
import { isMesh } from '@/three/robot-loading';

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

export function FieldProjector({ onChange }: { onChange: (projection: FieldProjection) => void }) {
	const [last] = useState(projectionState);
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
				// The model can replace the floor or change border opacity without moving the camera.
				const surfaces: Mesh[] = [];
				scene.traverseVisible((object) => {
					if (!isMesh(object)) {
						return;
					}
					const { material, userData } = object;
					if (
						userData['fieldFloor'] === true ||
						(userData['fieldSurface'] === true &&
							material instanceof Material &&
							material.visible &&
							!material.transparent &&
							material.opacity === 1)
					) {
						surfaces.push(object);
					}
				});
				const hit = raycaster.intersectObjects(surfaces, false)[0]?.point;
				return hit && { x: hit.x, y: hit.y, z: hit.z };
			},
		});
	});
	return null;
}
