import { Line, useTexture } from '@react-three/drei';
import { useLoader, useThree } from '@react-three/fiber';
import { type ReactNode, type Ref, Suspense, useEffect, useEffectEvent, useImperativeHandle, useMemo } from 'react';
import { Material, type Mesh, Plane, Raycaster, SRGBColorSpace, Vector2, Vector3 } from 'three';
import { acceleratedRaycast, MeshBVH } from 'three-mesh-bvh';
import type { AprilTagFamily } from '@/three/apriltag-patterns';
import { addAprilTags } from '@/three/apriltags';
import { floorOffset } from '@/three/field-poses';
import { gltfLoader } from '@/three/gltf-loader';
import { isMesh } from '@/three/robot-loading';
import type { PointerInField } from '@/widgets/field/field';
import { fieldBackground, type FieldSize, isOnField } from '@/widgets/field/geometry';
import { surfacePoint } from './field-surface';
import type { Position } from '@/widgets/field/measurements';
import { useSeasonFile } from '@/widgets/field/season-files';
import { currentSeason, type FieldSeason } from '@/widgets/field/seasons';
import type { OptionValues } from '@doglog/dashboards/widgets/widget-definition';
import { fieldMargin } from '@/widgets/field/seasons/season';

// Extensions' models use these names too, so they're documented in the SDK's `FieldDefinition`
const stagedGamePiecesNode = 'StagedGamePieces';
/** Name of the node in the field's model holding its perimeter: the guardrails and alliance walls */
const fieldBorderNode = 'FieldBorder';
/**
 * Opacity of the clear acrylic at the driver stations and human player outposts, so the field can be seen through it.
 */
const glassOpacity = 0.08;
/** Opacity of the perimeter's other parts when it's see-through, and of its plastic */
const seeThroughOpacity = 0.12;
const seeThroughGlassOpacity = 0.03;

// Loads as soon as the field's 3D view is imported, which a field in 2D does in the background. Past seasons' models
// are downloaded first, see `prefetchSeasonModel()`.
if (currentSeason.model !== undefined) {
	useLoader.preload(gltfLoader, currentSeason.model);
}

/**
 * Finding what's under the pointer, ex. to zoom toward it, only tests the triangles near it instead of all of them.
 * Copies of the field share geometries, so each tree is built once.
 */
function accelerateRaycasts(mesh: Mesh): void {
	mesh.geometry.boundsTree ??= new MeshBVH(mesh.geometry);
	mesh.raycast = acceleratedRaycast;
}

function FieldModel({
	url,
	aprilTags,
	stagedGamePieces,
	seeThroughBorder,
	onDrawn,
}: {
	url: string;
	aprilTags: AprilTagFamily | undefined;
	stagedGamePieces: boolean;
	seeThroughBorder: boolean;
	/** Called once it's loaded and in the scene */
	onDrawn?: () => void;
}) {
	const { scene } = useLoader(gltfLoader, url);
	const model = addAprilTags(scene.clone(), aprilTags);
	// Each copy's perimeter has its own materials, since each widget can make it see-through
	model.getObjectByName(fieldBorderNode)?.traverse((object) => {
		if (isMesh(object) && object.material instanceof Material) {
			object.material = object.material.clone();
			object.material.userData['glass'] = object.material.transparent;
		}
	});
	const invalidate = useThree((state) => state.invalidate);
	useEffect(() => {
		// Stickers sit a fraction of a millimeter off the parts they're on, closer than the depth buffer can tell apart,
		// so they're drawn in front of them. Every copy shares these materials and sets the same values.
		model.traverse((object) => {
			if (!isMesh(object)) {
				return;
			}
			const { material } = object;
			if (material instanceof Material) {
				if (material.userData['decal'] === true) {
					material.polygonOffset = true;
					material.polygonOffsetFactor = -1;
					material.polygonOffsetUnits = -4;
				}
				// The outpost exchange acrylic sits outside FieldBorder and stays clear in either border mode.
				if (object.name.startsWith('GE-26010_') && material.transparent) {
					material.opacity = glassOpacity;
				}
			}
			if (object.userData['fieldSurface'] !== false) {
				object.userData['fieldSurface'] = true;
			}
			accelerateRaycasts(object);
		});
		for (const name of [stagedGamePiecesNode, fieldBorderNode]) {
			model.getObjectByName(name)?.traverse((object) => {
				object.userData['fieldSurface'] = false;
			});
		}
		invalidate();
	}, [model, invalidate]);
	useEffect(() => {
		const staged = model.getObjectByName(stagedGamePiecesNode);
		if (staged) {
			staged.visible = stagedGamePieces;
			invalidate();
		}
	}, [model, stagedGamePieces, invalidate]);
	useEffect(() => {
		model.getObjectByName(fieldBorderNode)?.traverse((object) => {
			if (!isMesh(object) || !(object.material instanceof Material)) {
				return;
			}
			const { material } = object;
			const glass = material.userData['glass'] === true;
			if (seeThroughBorder) {
				material.opacity = glass ? seeThroughGlassOpacity : seeThroughOpacity;
			} else {
				material.opacity = glass ? glassOpacity : 1;
			}
			material.transparent = material.opacity < 1;
			// Parts behind see-through ones are still drawn
			material.depthWrite = !material.transparent;
			material.needsUpdate = true;
		});
		invalidate();
	}, [model, seeThroughBorder, invalidate]);
	const drawn = useEffectEvent(() => onDrawn?.());
	useEffect(() => drawn(), []);
	return <primitive object={model} />;
}

/**
 * The season's field model, or its floor while the model loads or when it isn't available, see the field widget.
 * `onReady` is called once the model is drawn, or once it's clear there won't be one.
 */
export function SeasonField({
	season,
	options,
	onReady,
}: {
	season: FieldSeason;
	options: OptionValues;
	onReady: () => void;
}) {
	const model = useSeasonFile(season, 'model');
	const image = useSeasonFile(season, 'image');
	const floorOnly = season.model === undefined || model.failed;
	const ready = useEffectEvent(onReady);
	useEffect(() => {
		if (floorOnly) {
			ready();
		}
	}, [floorOnly]);
	const floor = <FieldFloor size={season} image={image.url} />;
	return model.url === undefined ? (
		floor
	) : (
		<Suspense fallback={floor}>
			<FieldModel
				url={model.url}
				aprilTags={season.aprilTags}
				stagedGamePieces={options['stagedGamePieces'] !== 'hidden'}
				seeThroughBorder={options['fieldBorder'] === 'see-through'}
				onDrawn={onReady}
			/>
		</Suspense>
	);
}

/**
 * The 2D field's top-down drawing on the floor, shown while the model loads, or only the field's boundary while the
 * drawing does too or isn't available, see the widget-field spec's unavailable field
 */
function FieldFloor({ size, image }: { size: FieldSize; image: string | undefined }) {
	const boundary = <BoundaryFloor size={size} />;
	return image === undefined ? (
		boundary
	) : (
		<Suspense fallback={boundary}>
			<ImageFloor size={size} image={image} />
		</Suspense>
	);
}

/** Where the drawing goes on the floor: it covers the field and its margin, with blue on the left like the 2D view */
function FloorPlane({ size: { length, width }, children }: { size: FieldSize; children: ReactNode }) {
	return (
		<mesh position={[length / 2, width / 2, 0]} userData={{ fieldFloor: true }}>
			<planeGeometry args={[length + fieldMargin * 2, width + fieldMargin * 2]} />
			{children}
		</mesh>
	);
}

function ImageFloor({ size, image }: { size: FieldSize; image: string }) {
	const texture = useTexture(image, (loaded) => {
		loaded.colorSpace = SRGBColorSpace;
	});
	return (
		<FloorPlane size={size}>
			<meshBasicMaterial map={texture} transparent alphaTest={0.05} />
		</FloorPlane>
	);
}

function BoundaryFloor({ size }: { size: FieldSize }) {
	const { length, width } = size;
	const corners = [
		[0, 0, floorOffset],
		[length, 0, floorOffset],
		[length, width, floorOffset],
		[0, width, floorOffset],
		[0, 0, floorOffset],
	] as const;
	return (
		<>
			<FloorPlane size={size}>
				<meshBasicMaterial color={fieldBackground} />
			</FloorPlane>
			<Line points={corners} color="white" transparent opacity={0.6} lineWidth={2} />
		</>
	);
}

export type FloorProjection = (
	surface?: boolean,
) => (client: { clientX: number; clientY: number }) => Position | undefined;

/** Reports the field position under the pointer, on the field surface or pencil plane, if it's on the field */
export function FloorPointer({
	surface,
	ref,
	size,
	pointerIn,
	onMove,
}: {
	ref: Ref<FloorProjection>;
	surface: boolean;
	size: FieldSize;
	pointerIn: PointerInField;
	onMove: (point: Position | undefined) => void;
}) {
	const get = useThree((state) => state.get);
	const activeCamera = useThree((state) => state.camera);
	const controls = useThree((state) => state.controls);
	const element = useThree((state) => {
		const connected: unknown = state.events.connected;
		return connected instanceof HTMLElement ? connected : state.gl.domElement;
	});
	// oxlint-disable-next-line studio/no-manual-memo -- Effects depend on it, and `react-hooks/exhaustive-deps` can't tell that React Compiler memoizes it
	const project = useMemo<FloorProjection>(() => {
		const raycaster = new Raycaster();
		raycaster.firstHitOnly = true;
		const floor = new Plane(new Vector3(0, 0, 1), 0);
		const ndc = new Vector2();
		const position = new Vector3();
		return (pickSurface = false) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			const { camera, scene } = get();
			return ({ clientX, clientY }) => {
				raycaster.setFromCamera(
					ndc.set(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2),
					camera,
				);
				if (pickSurface) {
					return surfacePoint(scene, raycaster, size);
				}
				const hit = raycaster.ray.intersectPlane(floor, position);
				return hit !== null && isOnField(hit, size) ? { x: hit.x, y: hit.y, z: 0 } : undefined;
			};
		};
	}, [element, get, size]);
	useImperativeHandle(ref, () => project, [project]);
	const report = useEffectEvent(onMove);
	const lastPointerIn = useEffectEvent(pointerIn);
	// The orbit view is framed when its controls attach; a matched view installs a different camera.
	useEffect(() => {
		const frame = requestAnimationFrame(() => {
			const current = get();
			if (current.camera !== activeCamera || current.controls !== controls) {
				return;
			}
			const point = lastPointerIn(element);
			report(point && project(surface)(point));
		});
		return () => cancelAnimationFrame(frame);
	}, [activeCamera, controls, element, get, project, surface]);
	useEffect(() => {
		const move = (event: PointerEvent) => report(project(surface)(event));
		const leave = () => report(undefined);
		element.addEventListener('pointermove', move);
		element.addEventListener('pointerleave', leave);
		return () => {
			element.removeEventListener('pointermove', move);
			element.removeEventListener('pointerleave', leave);
		};
	}, [element, project, surface]);
	return null;
}
