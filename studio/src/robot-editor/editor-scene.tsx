// The Robot editor's 3D view: the robot's model split into its parts, where clicking picks nodes
import { useThree } from '@react-three/fiber';
import { useSelector } from '@tanstack/react-store';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { type Camera, type Group, type Matrix4, type Mesh, Raycaster, Vector2, type Vector3 } from 'three';
import { type Claims, type EditorModel, pickedNode } from '@/robot-editor/editor-model';
import { editRobot, hoverAtom, menuNodesAtom, selectionAtom, snapAtom } from '@/robot-editor/editor-state';
import { AxisMarker } from '@/robot-editor/axis-marker';
import { BoxSelect } from '@/robot-editor/box-select';
import { EditorGizmo } from '@/robot-editor/gizmo';
import { MotionPreview } from '@/robot-editor/motion-preview';
import { hovered, NodeHighlight, selected } from '@/robot-editor/node-highlight';
import { movePivot } from '@/robot-editor/part-edits';
import type { RobotJson } from '@doglog/dashboards/three/project-schema';
import { isMesh } from '@/three/robot-loading';
import { useThemeColor } from '@/three/theme';
import { isOverViewCube } from '@/three/view-cube-pointer';

/** How far the pointer can move between pressing and releasing for it to be a click, in pixels */
const clickSlop = 4;

const raycaster = new Raycaster();
raycaster.firstHitOnly = true;

/** The surface under a point of the canvas, in normalized device coordinates: its node, and the point in robot coordinates */
function hitAt(
	meshes: readonly Mesh[],
	pointer: Vector2,
	camera: Camera,
): { node: number; point: Vector3 } | undefined {
	raycaster.setFromCamera(pointer, camera);
	const [hit] = raycaster.intersectObjects([...meshes], false).toSorted((a, b) => a.distance - b.distance);
	if (!hit?.face || !isMesh(hit.object)) {
		return undefined;
	}
	return { node: hit.object.geometry.getAttribute('node').getX(hit.face.a), point: hit.point };
}

/** Whether a node is selected or inside a selected node */
function inSelection(model: EditorModel, node: number, selection: ReadonlySet<number>): boolean {
	for (let current: number | undefined = node; current !== undefined; current = model.nodes[current]!.parent) {
		if (selection.has(current)) {
			return true;
		}
	}
	return false;
}

/** Sets the nodes the 3D view's menu acts on: the selection when it was right-clicked, or the node right-clicked, which is selected */
function pickForMenu(model: EditorModel, node: number | undefined): void {
	const { nodes } = selectionAtom.get();
	if (node === undefined) {
		menuNodesAtom.set(undefined);
		return;
	}
	const selection = new Set(nodes);
	if (inSelection(model, node, selection)) {
		menuNodesAtom.set(nodes);
	} else {
		const picked = pickedNode(model, node, selection);
		selectionAtom.set({ nodes: [picked], part: undefined });
		menuNodesAtom.set([picked]);
	}
}

/**
 * Pick nodes by clicking, or snap a part's pivot to the point clicked, see `snapAtom`, and set the hovered node while
 * the pointer is over the robot. Right-clicking picks the nodes for the 3D view's menu, and double-clicking the robot
 * doesn't reset the view. Clicks on the gizmo's handles, which set `gizmoPressedRef`, are left to it.
 */
function Picker({
	model,
	meshes,
	pointable,
	gizmoPressedRef,
}: {
	model: EditorModel;
	meshes: readonly Mesh[];
	pointable: boolean;
	gizmoPressedRef: RefObject<boolean>;
}) {
	const { gl, camera } = useThree();
	useEffect(() => {
		const canvas = gl.domElement;
		const pointerOf = (event: MouseEvent) => {
			const rect = canvas.getBoundingClientRect();
			return new Vector2(
				((event.clientX - rect.left) / rect.width) * 2 - 1,
				-((event.clientY - rect.top) / rect.height) * 2 + 1,
			);
		};
		let down: { x: number; y: number; button: number } | undefined;
		const onPointerDown = (event: PointerEvent) => {
			down = isOverViewCube(canvas) ? undefined : { x: event.clientX, y: event.clientY, button: event.button };
		};
		// Before the scene opens its menu when the right button is released
		const onPointerUp = (event: PointerEvent) => {
			const onGizmo = gizmoPressedRef.current;
			gizmoPressedRef.current = false;
			const pressed = down;
			down = undefined;
			if (
				onGizmo ||
				pressed?.button !== event.button ||
				Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > clickSlop
			) {
				return;
			}
			if (event.button === 2) {
				pickForMenu(model, hitAt(meshes, pointerOf(event), camera)?.node);
				return;
			}
			if (event.button !== 0) {
				return;
			}
			const hit = hitAt(meshes, pointerOf(event), camera);
			const snapping = snapAtom.get();
			if (snapping !== undefined) {
				snapAtom.set(undefined);
				if (hit) {
					editRobot((json) => movePivot(json, snapping, hit.point));
				}
				return;
			}
			const node = hit?.node;
			const { nodes } = selectionAtom.get();
			const adding = event.metaKey || event.ctrlKey || event.shiftKey;
			if (node === undefined) {
				if (!adding) {
					selectionAtom.set({ nodes: [], part: undefined });
				}
				return;
			}
			const picked = pickedNode(model, node, new Set(nodes));
			if (!adding) {
				selectionAtom.set({ nodes: [picked], part: undefined });
			} else if (nodes.includes(picked)) {
				selectionAtom.set({ nodes: nodes.filter((other) => other !== picked), part: undefined });
			} else {
				selectionAtom.set({ nodes: [...nodes, picked], part: undefined });
			}
			hoverAtom.set(undefined);
		};
		const onPointerMove = (event: PointerEvent) => {
			if (!pointable || event.buttons !== 0) {
				return;
			}
			const node = isOverViewCube(canvas) ? undefined : hitAt(meshes, pointerOf(event), camera)?.node;
			hoverAtom.set(node === undefined ? undefined : pickedNode(model, node, new Set(selectionAtom.get().nodes)));
		};
		const onPointerLeave = () => hoverAtom.set(undefined);
		// The scene resets its view on double-click, which is only for empty space around the robot and its view cube
		const onDoubleClick = (event: MouseEvent) => {
			if (isOverViewCube(canvas) || hitAt(meshes, pointerOf(event), camera)) {
				event.stopPropagation();
			}
		};
		canvas.addEventListener('pointerdown', onPointerDown);
		canvas.addEventListener('dblclick', onDoubleClick);
		canvas.addEventListener('pointerup', onPointerUp);
		canvas.addEventListener('pointermove', onPointerMove);
		canvas.addEventListener('pointerleave', onPointerLeave);
		return () => {
			canvas.removeEventListener('pointerdown', onPointerDown);
			canvas.removeEventListener('dblclick', onDoubleClick);
			canvas.removeEventListener('pointerup', onPointerUp);
			canvas.removeEventListener('pointermove', onPointerMove);
			canvas.removeEventListener('pointerleave', onPointerLeave);
		};
	}, [gl, camera, model, meshes, pointable, gizmoPressedRef]);
	return null;
}

/** Each node's highlight flags: selected and hovered nodes, with everything inside them */
function highlightFlags(model: EditorModel, selection: readonly number[], hover: number | undefined): Uint8Array {
	const flags = new Uint8Array(model.nodes.length);
	for (const node of selection) {
		flags[node] = selected;
	}
	if (hover !== undefined) {
		flags[hover]! |= hovered;
	}
	// Parents come before their children
	for (const [index, { parent }] of model.nodes.entries()) {
		if (parent !== undefined) {
			flags[index]! |= flags[parent]!;
		}
	}
	return flags;
}

function useHighlight(model: EditorModel, meshes: readonly Mesh[]): void {
	const [highlight] = useState(() => new NodeHighlight(model.nodes.length));
	useEffect(() => () => highlight.dispose(), [highlight]);
	const color = useThemeColor('var(--color-accent)');
	const { nodes } = useSelector(selectionAtom);
	const hover = useSelector(hoverAtom);
	const invalidate = useThree((state) => state.invalidate);
	useEffect(() => {
		highlight.setColor(color);
		highlight.set(highlightFlags(model, nodes, hover));
		for (const mesh of meshes) {
			if (!Array.isArray(mesh.material)) {
				highlight.patch(mesh.material);
			}
		}
		// The scene draws on demand
		invalidate();
	}, [highlight, color, model, nodes, hover, meshes, invalidate]);
}

/**
 * The robot's model in the editor, its body placed by `mount` and each part by its placement, where the CAD placed
 * it. Groups are the body's, 0, and each part's, from 1.
 */
export function EditorRobot({
	robot,
	claims,
	model,
	meshes,
	pointable,
	mount,
	placements,
}: {
	robot: RobotJson;
	claims: Claims;
	model: EditorModel;
	/** The model merged by `useMergedMeshes()`, with the body's group 0 and each part's from 1 */
	meshes: readonly Mesh[];
	pointable: boolean;
	mount: Matrix4;
	placements: readonly Matrix4[];
}) {
	useHighlight(model, meshes);
	const gizmoPressedRef = useRef(false);
	const partGroups = useRef<(Group | null)[]>([]);
	const inGroup = (group: number) => meshes.filter((mesh) => mesh.userData['group'] === group);
	return (
		<>
			<Picker model={model} meshes={meshes} pointable={pointable} gizmoPressedRef={gizmoPressedRef} />
			<BoxSelect model={model} />
			<MotionPreview robot={robot} mount={mount} groups={partGroups} placements={placements} />
			<EditorGizmo robot={robot} claims={claims} pressedRef={gizmoPressedRef} />
			<AxisMarker robot={robot} claims={claims} />
			<group matrix={mount} matrixAutoUpdate={false}>
				{inGroup(0).map((mesh) => (
					<primitive key={mesh.uuid} object={mesh} />
				))}
			</group>
			{placements.map((placement, index) => (
				<group
					// oxlint-disable-next-line react/no-array-index-key -- Parts are placed by index
					key={index}
					ref={(group) => {
						partGroups.current[index] = group;
					}}
					matrix={placement}
					matrixAutoUpdate={false}
				>
					{inGroup(index + 1).map((mesh) => (
						<primitive key={mesh.uuid} object={mesh} />
					))}
				</group>
			))}
		</>
	);
}

/**
 * The model as it's read, before its meshes are merged to be edited, placed by `mount`. It's a copy, sharing the
 * model's geometries, since the model itself is measured outside the scene.
 */
export function LoadingModel({ model, mount }: { model: EditorModel; mount: Matrix4 }) {
	const [copy] = useState(() => {
		const root = model.root.clone();
		// Its matrix may be wherever it was last measured, see `meshBoxes()`
		root.matrix.identity();
		root.matrixAutoUpdate = false;
		return root;
	});
	return (
		<group matrix={mount} matrixAutoUpdate={false}>
			<primitive object={copy} />
		</group>
	);
}
