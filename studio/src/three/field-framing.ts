// Where the field widget's 3D camera can be, and how it aims at what the user points at, see `@/three/field-camera`
import type { RootState } from '@react-three/fiber';
import { type Camera, MathUtils, Mesh, type Object3D, Plane, Raycaster, Vector2, Vector3 } from 'three';
import type { TopView } from '@/widgets/field/geometry';

/** The field's size in meters, from the origin along +X and +Y, and the direction the default view looks from */
export type FieldFraming = {
	readonly length: number;
	readonly width: number;
	/** Radians counterclockwise from +X, of the direction from the field's center to the camera */
	readonly azimuth: number;
	/** The camera's vertical field of view in degrees */
	readonly fov: number;
};

/**
 * Has the field widget's 3D camera look straight down like its 2D view, so switching between them moves the camera
 * instead of cutting, see `FieldCameraRig`
 */
export type LookDown = {
	/** Whether the camera looks down, or goes back to where it was */
	active: boolean;
	/**
	 * What the 2D view shows, `undefined` before it's laid out or once it's gone, read every frame the camera moves. The
	 * camera keeps the last one.
	 */
	topView: () => TopView | undefined;
	/** Whether what the camera looks down at is loaded, ex. the field's model, which `onDown` waits for */
	ready: boolean;
	/**
	 * Called while `active` and `ready` once the camera is drawn close enough to looking down for the views to fade into
	 * each other. Going back waits until `active` is unset.
	 */
	onDown: () => void;
};

/** The camera's nearest and farthest drawn distances in meters, while it isn't looking down like the 2D view */
export const cameraNear = 0.05;
export const cameraFar = 200;

/**
 * The camera's vertical field of view in degrees while it looks down like the 2D view. It's narrow, from far above, so
 * the field is drawn with almost no perspective, like the 2D view's drawing.
 */
export const topDownFov = 3;

/** The default view's angle above the floor */
export const resetElevation = 0.7;
/** The camera stays above what it orbits by this angle, which keeps it above the floor when that's the floor */
export const minElevation = 0.03;
/** The camera stays this many meters above the floor */
const minHeight = 0.05;
/** The closest the camera zooms to what's under the pointer, in meters */
export const minDistance = 0.1;
/** How far the camera can be from the field's center, as a multiple of the default view's distance */
export const zoomOut = 2;
/**
 * After this many milliseconds, the next arrow key starts a new orbit gesture.
 * Only check for a new pivot once per gesture to avoid raycasting every frame while panning and orbiting.
 */
export const gestureGap = 150;
/** Room around the field in the default view, as a fraction of its size */
const framingMargin = 1.12;

const zAxis = new Vector3(0, 0, 1);
const floor = new Plane(zAxis, 0);
const raycaster = new Raycaster();
// Only the nearest hit is used, so the field's meshes stop at their first, see `FieldModel`
raycaster.firstHitOnly = true;
/** The center of the view, in normalized device coordinates */
const viewCenter = new Vector2(0, 0);
// Mouse and keyboard share the controls' mutable target. Only pick a new pivot once that target moves.
const orbitPivots = new WeakMap<Vector3, Vector3>();

/**
 * How far the default view is from the field's center, the closest the camera can be with the field's corners in a
 * canvas of `size`. With perspective, the field's near end takes more of the view than its far end.
 */
export function framingDistance(
	{ length, width, azimuth, fov }: FieldFraming,
	size: { width: number; height: number },
): number {
	const halfHeight = Math.tan(MathUtils.degToRad(fov / 2)) / framingMargin;
	const halfWidth = halfHeight * (size.height > 0 ? size.width / size.height : 1);
	const center = new Vector3(length / 2, width / 2, 0);
	const direction = new Vector3(
		Math.cos(azimuth) * Math.cos(resetElevation),
		Math.sin(azimuth) * Math.cos(resetElevation),
		Math.sin(resetElevation),
	);
	const forward = direction.clone().negate();
	const right = new Vector3().crossVectors(forward, zAxis).normalize();
	const screenUp = new Vector3().crossVectors(right, forward);
	const corners = [
		[0, 0],
		[length, 0],
		[0, width],
		[length, width],
	].map(([x = 0, y = 0]) => new Vector3(x, y, 0));
	const fits = (distance: number) => {
		const camera = center.clone().addScaledVector(direction, distance);
		return corners.every((corner) => {
			const offset = corner.clone().sub(camera);
			const depth = offset.dot(forward);
			return (
				depth > 0 &&
				Math.abs(offset.dot(right)) <= depth * halfWidth &&
				Math.abs(offset.dot(screenUp)) <= depth * halfHeight
			);
		});
	};
	let near = 1;
	let far = 200;
	for (let step = 0; step < 30; step++) {
		const middle = (near + far) / 2;
		if (fits(middle)) {
			far = middle;
		} else {
			near = middle;
		}
	}
	return far;
}

/** Where the camera is, as radians around and above the point it orbits, and meters from it */
export type Orbit = { target: Vector3; azimuth: number; elevation: number; distance: number };

/** Rotate the user's pan offset along with the camera so the robot stays at the same point on screen. */
export function followOrbit(orbit: Orbit, before: Vector3 | undefined, position: Vector3, rotation: number): Orbit {
	return {
		...orbit,
		azimuth: orbit.azimuth + rotation,
		target: before ? orbit.target.clone().sub(before).applyAxisAngle(zAxis, rotation).add(position) : position.clone(),
	};
}

/** The orbit around `target` that has the camera at `position` */
export function orbitAround(target: Vector3, position: Vector3): Orbit {
	const offset = new Vector3().subVectors(position, target);
	const distance = offset.length();
	return {
		target,
		azimuth: Math.atan2(offset.y, offset.x),
		elevation: Math.asin(MathUtils.clamp(offset.z / distance, -1, 1)),
		distance,
	};
}

/** Height of the tallest field elements, in meters, for the field's extent in `fieldDepth()` */
const fieldHeight = 2.5;

/** How far ahead of the camera, along its view direction, the field's farthest corner is */
function fieldDepth(camera: Camera, { length, width }: FieldFraming): number {
	const forward = camera.getWorldDirection(new Vector3());
	let depth = 0;
	for (const x of [0, length]) {
		for (const y of [0, width]) {
			for (const z of [0, fieldHeight]) {
				depth = Math.max(depth, new Vector3(x, y, z).sub(camera.position).dot(forward));
			}
		}
	}
	return depth;
}

/**
 * How far ahead of the camera, along its view direction, the first thing drawn at `pointer` (normalized device
 * coordinates) is, or the floor when nothing is. Never past the field's far side: the floor near the horizon, or the
 * sky, would put it so far that panning there would fling the camera.
 */
function depthAt(
	{ scene, camera }: Pick<RootState, 'scene' | 'camera'>,
	pointer: Vector2,
	field: FieldFraming,
): number {
	raycaster.setFromCamera(pointer, camera);
	// Hidden objects, like the staged game pieces, can still be hit, and lines are too thin to aim at
	const meshes: Object3D[] = [];
	scene.traverseVisible((object) => {
		if (object instanceof Mesh && !('isLineSegments2' in object)) {
			meshes.push(object);
		}
	});
	const hit = raycaster.intersectObjects(meshes, false)[0]?.point ?? raycaster.ray.intersectPlane(floor, new Vector3());
	const farthest = fieldDepth(camera, field);
	return Math.min(hit?.sub(camera.position).dot(camera.getWorldDirection(new Vector3())) ?? farthest, farthest);
}

/**
 * Panning uses the depth under the pointer so the grabbed point follows the drag.
 * Orbiting uses the depth at the center of the view and keeps that pivot even if something blocks it.
 * Moving the target along the center line leaves the camera in place.
 */
export function aim(
	state: Pick<RootState, 'scene' | 'camera'>,
	target: Vector3,
	field: FieldFraming,
	pointer?: Vector2,
) {
	if (!pointer && orbitPivots.get(target)?.equals(target) === true) {
		return;
	}
	const { camera } = state;
	const depth = Math.max(depthAt(state, pointer ?? viewCenter, field), minDistance);
	target.copy(camera.position).addScaledVector(camera.getWorldDirection(new Vector3()), depth);
	if (!pointer) {
		orbitPivots.set(target, target.clone());
	}
}

/**
 * Zooming moves the camera by a share of its distance to the orbit target. The target is put this far ahead, in
 * meters, when the camera is close to the field, so zooming there moves at one steady speed.
 */
const minZoomDistance = 4;

/**
 * Moves the orbit target along the view's center line, without moving the camera, so zooming moves at a speed set by
 * how far the camera is from the field: faster from far above or away, and steady near it. It doesn't depend on
 * what's under the pointer, so it doesn't change as the pointer moves over the field, or slow down near things.
 */
export function aimZoom(camera: Camera, target: Vector3, { length, width }: FieldFraming) {
	const { x, y, z } = camera.position;
	const distance = Math.hypot(Math.max(-x, 0, x - length), Math.max(-y, 0, y - width), z);
	target
		.copy(camera.position)
		.addScaledVector(camera.getWorldDirection(new Vector3()), Math.max(distance, minZoomDistance));
}

/** Keeps the camera above the floor and near the field, moving the orbit target with it so it doesn't turn */
export function keepInBounds(
	camera: Camera,
	target: Vector3,
	field: FieldFraming,
	size: { width: number; height: number },
) {
	const center = new Vector3(field.length / 2, field.width / 2, 0);
	const offset = camera.position.clone().sub(center);
	const maxDistance = framingDistance(field, size) * zoomOut;
	const correction = new Vector3();
	if (offset.length() > maxDistance) {
		correction.copy(offset).multiplyScalar(maxDistance / offset.length() - 1);
	}
	correction.z = Math.max(correction.z, minHeight - camera.position.z);
	if (correction.lengthSq() === 0) {
		return;
	}
	camera.position.add(correction);
	target.add(correction);
	camera.updateMatrixWorld();
}
