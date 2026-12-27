// oxlint-disable max-lines -- The camera's orbit and looking down like the 2D view share its state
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
import { type Camera, MathUtils, PerspectiveCamera, Vector2, Vector3 } from 'three';
import { duration, easing, useMotionTransition } from '@/lib/motion';
import { maxElevation, type Rig } from '@/three/camera';
import {
	aim,
	aimZoom,
	cameraFar,
	cameraNear,
	type FieldFraming,
	followOrbit,
	framingDistance,
	gestureGap,
	keepInBounds,
	type LookDown,
	minDistance,
	minElevation,
	type Orbit,
	orbitAround,
	resetElevation,
	topDownFov,
	zoomOut,
} from '@/three/field-framing';
import { useDriverStationWatch } from '@/three/field-watch';
import { isControls, turn, useShiftSpeedup } from '@/three/orbit';
import type { TopView } from '@/widgets/field/geometry';
import { fieldView, saveFieldView } from '@/widgets/field/saved-view';
import { fieldMargin } from '@/widgets/field/seasons/season';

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
			// The controls are off while the camera looks down like the 2D view, see `FieldCameraRig`
			if (orbitControls?.enabled !== true) {
				return;
			}
			// While following a robot, the camera orbits and zooms around it
			if (following && !(event instanceof PointerEvent && pans(event))) {
				return;
			}
			if (event instanceof WheelEvent) {
				aimZoom(orbitControls.object, orbitControls.target, field);
			} else if (pans(event)) {
				const { left, top, width, height } = element.getBoundingClientRect();
				const pointer = new Vector2(((event.clientX - left) / width) * 2 - 1, 1 - ((event.clientY - top) / height) * 2);
				aim(get(), orbitControls.target, field, pointer);
			} else {
				aim(get(), orbitControls.target, field);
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

export type Following = {
	id: string;
	heading: number | undefined;
	position: Vector3 | undefined;
	from: Vector3 | undefined;
};

/** With easeInOut, the last 13% of travel takes about a quarter of the move, matching the short fade. */
const fadeProgress = 0.87;

/** Reused by every frame of looking down, see `FieldCameraRig` */
const topDownTarget = new Vector3();
const lookDownTarget = new Vector3();

/** Puts the camera where `orbit` has it, without keeping it in bounds */
function moveCamera(camera: Camera, { target, azimuth, elevation, distance }: Orbit) {
	const flat = Math.cos(elevation) * distance;
	camera.position.set(
		target.x + Math.cos(azimuth) * flat,
		target.y + Math.sin(azimuth) * flat,
		target.z + Math.sin(elevation) * distance,
	);
}

/**
 * The orbit that shows the field from straight above like the 2D view `view`, in a canvas of `size` with the camera's
 * field of view at `topDownFov`. Without a 2D view, it fits the field and its margin in the canvas, like the 2D view
 * does without a legend.
 */
function topDownOrbit(field: FieldFraming, size: Size, view: TopView | undefined): Orbit {
	// The 2D view has the field's length across the screen when it's seen from a side
	const sideways = Math.abs(Math.sin(field.azimuth)) > Math.SQRT1_2;
	const across = (sideways ? field.length : field.width) + fieldMargin * 2;
	const tall = (sideways ? field.width : field.length) + fieldMargin * 2;
	const { center, metersPerPixel } = view ?? {
		center: { x: field.length / 2, y: field.width / 2 },
		metersPerPixel: Math.max(across / size.width, tall / size.height),
	};
	return {
		target: topDownTarget.set(center.x, center.y, 0),
		// From the 2D view's bottom edge, so its top is up on screen
		azimuth: field.azimuth,
		elevation: maxElevation,
		distance: (metersPerPixel * size.height) / 2 / halfTan(topDownFov),
	};
}

/** The tangent of half of a field of view in degrees, half the view's height at a distance of 1 */
function halfTan(fov: number): number {
	return Math.tan(MathUtils.degToRad(fov / 2));
}

/**
 * Moves the camera around the field, and to its default view. Render it inside the scene's canvas.
 *
 * With `lookDown`, the camera can look straight down at the field like the 2D view, see `LookDown`. It starts there
 * when it's mounted looking down. While it's there or on its way, the controls are off and the rig's other moves are
 * ignored, and it goes back to its orbit when it's done.
 */
export function FieldCameraRig({
	ref,
	field,
	viewKey,
	following,
	lookDown,
}: {
	ref: Ref<Rig>;
	field: FieldFraming;
	viewKey?: string;
	following?: Following;
	lookDown?: LookDown;
}) {
	// three.js objects are changed in place, outside of React's state
	const get = useThree((state) => state.get);
	const controls = useThree((state) => state.controls);
	const transition = useMotionTransition({ duration: duration.medium, ease: easing.move });
	const lookDownTransition = useMotionTransition({ duration: duration.mediumMax, ease: 'easeInOut' });
	const moving = useRef<AnimationPlaybackControls>(undefined);
	const lookingDown = lookDown?.active ?? false;
	/** How far the camera has moved from its orbit to looking down like the 2D view, from 0 to 1 */
	const down = useRef(lookingDown ? 1 : 0);
	/** The orbit the camera looks down from and goes back to, seen in a canvas of `size` */
	const rest = useRef<{ orbit: Orbit; size: Size }>(undefined);
	const lowering = useRef<AnimationPlaybackControls>(undefined);
	/** What the 2D view showed last, which the camera keeps rising from after the 2D view is gone */
	const lastTopView = useRef<TopView>(undefined);

	const center = () => new Vector3(field.length / 2, field.width / 2, 0);

	const current = (): Orbit => {
		const { camera, controls: orbitControls } = get();
		return orbitAround(isControls(orbitControls) ? orbitControls.target.clone() : center(), camera.position);
	};

	const place = (orbit: Orbit) => {
		// Waits until the camera is back from looking down
		if (down.current > 0) {
			return;
		}
		const { camera, controls: orbitControls, invalidate, size } = get();
		const { target } = orbit;
		moveCamera(camera, orbit);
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

	/** `orbit` moved to look at what the 2D view shows from the same direction, or at the whole field */
	const showing = (orbit: Orbit, view: TopView | undefined): Orbit => {
		const { size } = get();
		return view === undefined
			? { ...orbit, target: center(), distance: framingDistance(field, size) }
			: {
					...orbit,
					target: new Vector3(view.center.x, view.center.y, 0),
					distance: (view.metersPerPixel * size.height) / 2 / halfTan(field.fov),
				};
	};

	/** The orbit the camera goes back to from looking down, framed for the canvas's size now */
	const restOrbit = (): Orbit => (rest.current ? reframed(rest.current.orbit, rest.current.size) : resetOrbit());

	/** Puts the camera at `orbit`, or has it go back there once it's done looking down */
	const settle = (orbit: Orbit) => {
		if (down.current > 0) {
			rest.current = { orbit, size: get().size };
		} else {
			place(orbit);
		}
	};

	/** Back at its orbit, with the camera's own lens and the controls on */
	const backFromLookingDown = () => {
		const { camera, controls: orbitControls } = get();
		const orbit = restOrbit();
		rest.current = undefined;
		down.current = 0;
		if (camera instanceof PerspectiveCamera) {
			camera.fov = field.fov;
			camera.near = cameraNear;
			camera.far = cameraFar;
			camera.updateProjectionMatrix();
		}
		if (isControls(orbitControls)) {
			orbitControls.enabled = true;
		}
		place(orbit);
	};

	const moveDown = useEffectEvent((to: 0 | 1) => {
		if (down.current === to && lowering.current === undefined) {
			return;
		}
		if (down.current === 0) {
			stop();
			rest.current = { orbit: current(), size: get().size };
		}
		lowering.current?.stop();
		lowering.current = animate(down.current, to, {
			...lookDownTransition,
			onUpdate: (progress) => {
				down.current = progress;
				get().invalidate();
			},
			onComplete: () => {
				lowering.current = undefined;
				if (to === 0) {
					backFromLookingDown();
				} else {
					down.current = 1;
					get().invalidate();
				}
			},
		});
	});
	useEffect(() => moveDown(lookingDown ? 1 : 0), [lookingDown]);
	// Draws again once it's ready, which `onDown` waits for
	const ready = lookDown?.ready;
	useEffect(() => {
		if (ready === true) {
			get().invalidate();
		}
	}, [get, ready]);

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
	const robotHeading = useRef<number>(undefined);
	const aimFromStation = useDriverStationWatch((target, from) => settle(orbitAround(target, from)));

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
		stop,
		orbit: (azimuth, elevation) => {
			const state = get();
			const now = performance.now();
			if (isControls(state.controls) && followed.current === undefined && now - lastOrbit.current >= gestureGap) {
				aim(state, state.controls.target, field);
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
		// Looking down sets the field of view while it moves
		if (camera instanceof PerspectiveCamera && down.current === 0) {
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
				const saved = viewKey === undefined ? undefined : fieldView(viewKey);
				const kept = saved?.camera;
				const shared = saved?.shared;
				let orbit = resetOrbit();
				if (kept?.azimuth === field.azimuth) {
					orbit = reframed({ ...kept.orbit, target: new Vector3().copy(kept.orbit.target) }, kept.size);
					if (shared?.from === '3d' && kept.robot && following && saved?.follow?.id === following.id) {
						followed.current = new Vector3().copy(kept.robot);
						robotHeading.current = kept.robotHeading;
					}
				}
				settle(shared?.from === '2d' ? showing(orbit, shared.view) : orbit);
			} else if (down.current > 0) {
				settle(resetOrbit());
			} else {
				animateTo(resetOrbit());
			}
		}
	});
	// The canvas can mount after the widget has already received the robot's first pose.
	const previous = useRef(following);
	useEffect(() => {
		if (!controls) {
			return;
		}
		const last = previous.current;
		previous.current = following;
		const { position, from, heading } = following ?? {};
		if (last?.id !== following?.id || !following || Boolean(last?.from) !== Boolean(from)) {
			followed.current = undefined;
			aimFromStation(undefined);
		}
		if (!position) {
			if (from) {
				followed.current = undefined;
			}
			aimFromStation(undefined);
			return;
		}
		const before = followed.current;
		const rotation =
			before && heading !== undefined && robotHeading.current !== undefined ? turn(robotHeading.current, heading) : 0;
		robotHeading.current = heading;
		if (rotation === 0 && before?.equals(position) === true && (!from || last?.from?.equals(from) === true)) {
			return;
		}
		followed.current = position;
		stop();
		aimFromStation(position, from);
		if (!from) {
			const orbit = down.current > 0 ? restOrbit() : current();
			settle(followOrbit(orbit, before, position, rotation));
		}
	});

	useFrame(({ camera, controls: orbitControls, size }) => {
		// Keep showing the same part of the field when the widget is resized, instead of zooming with the canvas's
		// height. Before it's drawn at the new size.
		const from = framedSize.current;
		if (from !== undefined && (from.width !== size.width || from.height !== size.height)) {
			framedSize.current = size;
			stop();
			place(reframed(current(), from));
		}
		const progress = down.current;
		if (size.width === 0 || size.height === 0) {
			return;
		}
		if (progress === 0) {
			// For the 2D view to show the same part of the field, once the camera is framed
			if (viewKey !== undefined && framed.current !== undefined) {
				const orbit = current();
				const { target, distance } = orbit;
				saveFieldView(viewKey, {
					camera: {
						orbit,
						azimuth: framed.current,
						size: { width: size.width, height: size.height },
						robot: following?.from ? undefined : followed.current,
						robotHeading: robotHeading.current,
					},
					shared: {
						from: '3d',
						view: {
							center: { x: target.x, y: target.y },
							metersPerPixel: (2 * distance * halfTan(field.fov)) / size.height,
						},
					},
				});
			}
			return;
		}
		// The controls would pull the camera back into bounds
		if (isControls(orbitControls)) {
			orbitControls.enabled = false;
		}
		// The camera narrows its field of view as it turns to look down, moving back to keep the same span of the field
		// in view, so the field flattens into the 2D view's drawing
		const start = restOrbit();
		lastTopView.current = lookDown?.topView() ?? lastTopView.current;
		const end = topDownOrbit(field, size, lastTopView.current);
		const lens = halfTan(field.fov) ** (1 - progress) * halfTan(topDownFov) ** progress;
		const span =
			(start.distance * halfTan(field.fov)) ** (1 - progress) * (end.distance * halfTan(topDownFov)) ** progress;
		const target = lookDownTarget.copy(start.target).lerp(end.target, progress);
		moveCamera(camera, {
			target,
			// Finish turning before the fade so a rotated field never overlaps the upright drawing.
			azimuth: start.azimuth + turn(start.azimuth, end.azimuth) * MathUtils.smoothstep(progress, 0, fadeProgress),
			elevation: start.elevation + (end.elevation - start.elevation) * progress,
			distance: span / lens,
		});
		camera.lookAt(target);
		if (camera instanceof PerspectiveCamera) {
			camera.fov = MathUtils.radToDeg(Math.atan(lens) * 2);
			// From far away the field is only a few meters deep, so depth is spread over it instead of the empty space
			// in front of it
			camera.near = cameraNear ** (1 - progress) * (end.distance / 2) ** progress;
			camera.far = cameraFar ** (1 - progress) * (end.distance * 2) ** progress;
			camera.updateProjectionMatrix();
		}
		// Once it's framed, so going back starts from the orbit it'll end at
		if (progress >= fadeProgress && lookingDown && lookDown?.ready === true && framed.current !== undefined) {
			lookDown?.onDown();
		}
	});
	useLayoutEffect(
		() => () => {
			moving.current?.stop();
			lowering.current?.stop();
		},
		[],
	);

	return null;
}
