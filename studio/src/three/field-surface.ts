import { isOnField, type FieldSize } from '@/widgets/field/geometry';
import { type Scene, type Mesh, Material, type Raycaster } from 'three';
import { isMesh } from '@/three/robot-loading';
export function surfacePoint(scene: Scene, raycaster: Raycaster, size: FieldSize) {
	// The model can replace the floor without moving the camera.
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
	return hit && isOnField(hit, size) ? { x: hit.x, y: hit.y, z: Math.abs(hit.z) < 0.005 ? 0 : hit.z } : undefined;
}
