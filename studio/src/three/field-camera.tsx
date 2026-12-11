// oxlint-disable max-lines -- The camera's controls, its moves, and the view it keeps and shares with the 2D view share its state
// The field widget's 3D camera: perspective, moving relative to what the user points at, and kept above the carpet and
// near the field
import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { type AnimationPlaybackControls, animate } from 'motion/react';
import {
	type ComponentRef,
	type Ref,
	useEffect,
	useEffectEvent,
	useImperativeHandle,
	useLayoutEffect,
	useRef,
} from 'react';
import { MathUtils, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { maxElevation, type Rig } from '@/three/camera';
import {
	aim,
	aimZoom,
	type FieldFraming,
	framingDistance,
	gestureGap,
	keepInBounds,
	minDistance,
	minElevation,
	type Orbit,
	orbitAround,
	resetElevation,
	viewCenter,
	zoomOut,
} from '@/three/field-framing';
import { useDriverStationWatch } from '@/three/field-watch';
import { isControls, turn, useShiftSpeedup } from '@/three/orbit';
import type { TopView } from '@/widgets/field/geometry';
import { share3dView, sharedView } from '@/widgets/field/shared-view';

/** How many times as fast wheel zoom is as in the robot widget, since the field is much bigger */
const fieldZoomSpeed = 2;
/** Meters per second of keyboard movement */
const keyboardMoveSpeed = 8;

type Size = { width: number; height: number };

/** The controls pan with the right button, or the left with a modifier, and swap them while Shift is held */
function pans(event: PointerEvent): boolean {
	return (
		(event.button === 0 && (event.shiftKey || event.ctrlKey || event.metaKey)) ||
		(event.button === 2 && !event.shiftKey)
	);
}

/** Orbit controls for the field, which move relative to what the user points at, see `aim()` */
export function FieldCameraControls({ field, following }: { field: FieldFraming; following: boolean }) {
	const get = useThree((state) => state.get);
	const size = useThree((state) => state.size);
	// Where drei's orbit controls listen for input
	const element = useThree((state) => {
		const connected: unknown = state.events.connected;
		return connected instanceof HTMLElement ? connected : state.gl.domElement;
	});
	const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
	useShiftSpeedup(controls, fieldZoomSpeed);

	useEffect(() => {
		// Runs before the controls handle the event, which they listen for without capturing
		const onInput = (event: PointerEvent | WheelEvent) => {
			const orbitControls = controls.current;
			if (!orbitControls) {
				return;
			}
			// While following a robot, the camera orbits and zooms around it
			if (following && !(event instanceof PointerEvent && pans(event))) {
				return;
			}
			if (event instanceof WheelEvent) {
				aimZoom(orbitControls.object, orbitControls.target, field);
			} else {
				const { left, top, width, height } = element.getBoundingClientRect();
				const pointer = new Vector2(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2);
				aim(get(), orbitControls.target, pans(event) ? pointer : viewCenter, field);
			}
			orbitControls.update();
		};
		element.addEventListener('pointerdown', onInput, { capture: true });
		element.addEventListener('wheel', onInput, { capture: true });
		return () => {
			element.removeEventListener('pointerdown', onInput, { capture: true });
			element.removeEventListener('wheel', onInput, { capture: true });
		};
	}, [element, get, field, following]);

	return (
		<OrbitControls
			ref={controls}
			makeDefault
			enableDamping={false}
			// Zooms toward what's under the pointer, ex. a robot near a wall
			zoomToCursor={!following}
			minDistance={minDistance}
			// Far enough to see across everywhere the camera is kept, see `keepInBounds()`, so zooming out at that edge doesn't
			// move the target away without bound
			maxDistance={framingDistance(field, size) * zoomOut * 2}
			maxPolarAngle={Math.PI / 2 - minElevation}
			onChange={() => {
				const orbitControls = controls.current;
				if (orbitControls) {
					// The canvas's size from the store, which is ahead of React's while it's resized, see `ResizeWithPane`
					keepInBounds(orbitControls.object, orbitControls.target, field, get().size);
				}
			}}
		/>
	);
}

/**
 * Each field's view while the app is open, by the scene's `viewKey`, so it's kept when the scene is drawn again, ex.
 * after its pane is split or moved, or the widget goes back to 3D
 */
const keptViews = new Map<string, { orbit: Orbit; azimuth: number; size: Size }>();

/** Moves the camera around the field, and to its default view. Render it inside the scene's canvas. */
export function FieldCameraRig({ ref, field, viewKey }: { ref: Ref<Rig>; field: FieldFraming; viewKey?: string }) {
	// three.js objects are changed in place, outside of React's state
	const get = useThree((state) => state.get);
	const controls = useThree((state) => state.controls);
	const transition = useMotionTransition({ duration: duration.medium, ease: easing.move });
	const moving = useRef<AnimationPlaybackControls>(undefined);

	const center = () => new Vector3(field.length / 2, field.width / 2, 0);

	const current = (): Orbit => {
		const { camera, controls: orbitControls } = get();
		return orbitAround(isControls(orbitControls) ? orbitControls.target.clone() : center(), camera.position);
	};

	const place = ({ target, azimuth, elevation, distance }: Orbit) => {
		const { camera, controls: orbitControls, invalidate, size } = get();
		const flat = Math.cos(elevation) * distance;
		camera.position.set(
			target.x + Math.cos(azimuth) * flat,
			target.y + Math.sin(azimuth) * flat,
			target.z + Math.sin(elevation) * distance,
		);
		keepInBounds(camera, target, field, size);
		camera.lookAt(target);
		if (isControls(orbitControls)) {
			orbitControls.target.copy(target);
			orbitControls.update();
		}
		invalidate();
	};

	const stop = () => {
		moving.current?.stop();
		moving.current = undefined;
	};

	/** Moves `orbit`, seen in a canvas of `from`, closer or farther so it shows the same part of the field now */
	const reframed = (orbit: Orbit, from: Size): Orbit => ({
		...orbit,
		distance: orbit.distance * (framingDistance(field, get().size) / framingDistance(field, from)),
	});

	const resetOrbit = (): Orbit => ({
		target: center(),
		azimuth: field.azimuth,
		elevation: resetElevation,
		distance: framingDistance(field, get().size),
	});

	/** The tangent of half the camera's field of view, half the view's height at a distance of 1 */
	const halfTan = () => Math.tan(MathUtils.degToRad(field.fov / 2));

	/** `orbit` moved to look at what the 2D view shows from the same direction, or at the whole field */
	const showing = (orbit: Orbit, view: TopView | undefined): Orbit => {
		const { size } = get();
		return view === undefined
			? { ...orbit, target: center(), distance: framingDistance(field, size) }
			: {
					...orbit,
					target: new Vector3(view.center.x, view.center.y, 0),
					distance: (view.metersPerPixel * size.height) / 2 / halfTan(),
				};
	};

	const animateTo = (to: Orbit) => {
		stop();
		const from = current();
		const azimuth = turn(from.azimuth, to.azimuth);
		moving.current = animate(0, 1, {
			...transition,
			onUpdate: (progress) =>
				place({
					target: from.target.clone().lerp(to.target, progress),
					azimuth: from.azimuth + azimuth * progress,
					elevation: from.elevation + (to.elevation - from.elevation) * progress,
					distance: from.distance * (to.distance / from.distance) ** progress,
				}),
		});
	};

	const lastOrbit = useRef(Number.NEGATIVE_INFINITY);
	/** The position the camera follows, where it was last */
	const followed = useRef<Vector3>(undefined);
	const watch = useDriverStationWatch((target, from) => place(orbitAround(target, from)));

	useImperativeHandle(ref, () => ({
		reset: () => animateTo(resetOrbit()),
		lookFrom: (direction) => {
			const horizontal = Math.hypot(direction.x, direction.y);
			animateTo({
				...current(),
				azimuth: horizontal < 1e-6 ? current().azimuth : Math.atan2(direction.y, direction.x),
				elevation: MathUtils.clamp(Math.atan2(direction.z, horizontal), minElevation, maxElevation),
			});
		},
		follow: (position, from) => {
			const last = followed.current;
			followed.current = position?.clone();
			if (from) {
				stop();
			}
			watch(position, from);
			if (position === undefined || from !== undefined || (last !== undefined && last.equals(position))) {
				return;
			}
			stop();
			const orbit = current();
			// Starts by looking at the robot, then moves with it
			place({ ...orbit, target: last === undefined ? position.clone() : orbit.target.add(position).sub(last) });
		},
		stop,
		orbit: (azimuth, elevation) => {
			const state = get();
			const now = performance.now();
			if (isControls(state.controls) && followed.current === undefined && now - lastOrbit.current >= gestureGap) {
				aim(state, state.controls.target, viewCenter, field);
			}
			lastOrbit.current = now;
			const orbit = current();
			place({
				...orbit,
				azimuth: orbit.azimuth + azimuth,
				elevation: MathUtils.clamp(orbit.elevation + elevation, minElevation, maxElevation),
			});
		},
		zoom: (seconds) => {
			const orbit = current();
			const distance = seconds * keyboardMoveSpeed;
			if (followed.current === undefined) {
				orbit.target.addScaledVector(get().camera.getWorldDirection(new Vector3()), distance);
			} else {
				// Keep looking at the followed robot and stop before passing through it
				orbit.distance = Math.max(minDistance, orbit.distance - distance);
			}
			place(orbit);
		},
		pan: (right, up) => {
			const { camera } = get();
			const orbit = current();
			const rightAxis = new Vector3().setFromMatrixColumn(camera.matrix, 0);
			const upAxis = new Vector3().setFromMatrixColumn(camera.matrix, 1);
			orbit.target
				.addScaledVector(rightAxis, right * keyboardMoveSpeed)
				.addScaledVector(upAxis, up * keyboardMoveSpeed);
			place(orbit);
		},
	}));

	useEffect(() => {
		const { camera, invalidate } = get();
		if (camera instanceof PerspectiveCamera) {
			camera.fov = field.fov;
			camera.updateProjectionMatrix();
			invalidate();
		}
	}, [get, field.fov]);

	// Frame the field once the controls exist, they move the camera when they're created, and again when the default
	// view's direction changes
	const framed = useRef<number>(undefined);
	const framedSize = useRef<Size>(undefined);
	useEffect(() => {
		if (controls && framed.current !== field.azimuth) {
			const first = framed.current === undefined;
			framed.current = field.azimuth;
			if (first) {
				framedSize.current = get().size;
				const kept = viewKey === undefined ? undefined : keptViews.get(viewKey);
				const orbit = kept?.azimuth === field.azimuth ? reframed(kept.orbit, kept.size) : resetOrbit();
				// What the 2D view shows, when the user moved it since the camera was last here
				const shared = viewKey === undefined ? undefined : sharedView(viewKey);
				place(shared?.from === '2d' ? showing(orbit, shared.view) : orbit);
			} else {
				animateTo(resetOrbit());
			}
		}
	});
	// Keep showing the same part of the field when the widget is resized, instead of zooming with the canvas's height.
	// Before it's drawn at the new size.
	useFrame(({ size }) => {
		const from = framedSize.current;
		if (from !== undefined && (from.width !== size.width || from.height !== size.height)) {
			framedSize.current = size;
			stop();
			place(reframed(current(), from));
		}
	});
	const keepView = useEffectEvent(() => {
		moving.current?.stop();
		if (viewKey !== undefined && framed.current !== undefined) {
			const orbit = current();
			const { size } = get();
			keptViews.set(viewKey, { orbit, azimuth: framed.current, size });
			// For the 2D view to show the same part of the field
			share3dView(viewKey, {
				center: { x: orbit.target.x, y: orbit.target.y },
				metersPerPixel: (2 * orbit.distance * halfTan()) / size.height,
			});
		}
	});
	// Save before the controls' passive cleanup clears the orbit target from the store.
	useLayoutEffect(() => () => keepView(), []);

	return null;
}
