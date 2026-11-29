// The Robot editor's box select tool: dragging a rectangle over the robot selects the nodes inside it
import { useThree } from '@react-three/fiber';
import { useSelector } from '@tanstack/react-store';
import { useEffect } from 'react';
import { type Box3, type Camera, type MOUSE, Vector3 } from 'three';
import { type EditorModel, nodesInBox } from '@/robot-editor/editor-model';
import { boxAtom, editedRobot, selectionAtom, sessionAtom, toolAtom } from '@/robot-editor/editor-state';
import { transformMatrix } from '@/three/poses';

/** How far the pointer moves before a press draws a box, in pixels, so clicks still pick nodes */
const dragSlop = 4;

type MouseButtons = { mouseButtons: Partial<Record<'LEFT' | 'MIDDLE' | 'RIGHT', MOUSE>> };

function hasMouseButtons(value: unknown): value is MouseButtons {
	return typeof value === 'object' && value !== null && 'mouseButtons' in value;
}

/** Whether a box on screen, in pixels from the canvas's corner, holds every corner of a box in the scene */
function holds(rect: { left: number; top: number; width: number; height: number }, size: DOMRect, camera: Camera) {
	const corner = new Vector3();
	return ({ min, max }: Box3) => {
		for (const x of [min.x, max.x]) {
			for (const y of [min.y, max.y]) {
				for (const z of [min.z, max.z]) {
					corner.set(x, y, z).project(camera);
					const left = ((corner.x + 1) / 2) * size.width - rect.left;
					const top = ((1 - corner.y) / 2) * size.height - rect.top;
					if (left < 0 || top < 0 || left > rect.width || top > rect.height) {
						return false;
					}
				}
			}
		}
		return true;
	};
}

/** Nodes without duplicates or nodes inside others of them, which they'd move anyway */
function withoutNested(model: EditorModel, nodes: readonly number[]): number[] {
	const all = new Set(nodes);
	const isNested = (node: number) => {
		for (let above = model.nodes[node]!.parent; above !== undefined; above = model.nodes[above]!.parent) {
			if (all.has(above)) {
				return true;
			}
		}
		return false;
	};
	return [...all].filter((node) => !isNested(node));
}

/** While box select is on, the left button draws a box instead of orbiting, see `boxAtom` */
export function BoxSelect({ model }: { model: EditorModel }) {
	const on = useSelector(toolAtom) === 'box';
	const get = useThree((state) => state.get);
	useEffect(() => {
		if (!on) {
			return undefined;
		}
		// three.js objects are changed in place, outside of React's state
		const { gl, camera, controls } = get();
		const canvas = gl.domElement;
		const buttons = hasMouseButtons(controls) ? controls.mouseButtons : undefined;
		if (hasMouseButtons(controls)) {
			const { LEFT: _, ...others } = controls.mouseButtons;
			controls.mouseButtons = others;
		}
		let start: { x: number; y: number } | undefined;
		const onPointerDown = (event: PointerEvent) => {
			const size = canvas.getBoundingClientRect();
			start = event.button === 0 ? { x: event.clientX - size.left, y: event.clientY - size.top } : undefined;
		};
		const onPointerMove = (event: PointerEvent) => {
			if (start === undefined || (event.buttons & 1) === 0) {
				return;
			}
			const size = canvas.getBoundingClientRect();
			const x = event.clientX - size.left;
			const y = event.clientY - size.top;
			if (boxAtom.get() !== undefined || Math.hypot(x - start.x, y - start.y) > dragSlop) {
				canvas.setPointerCapture(event.pointerId);
				const left = Math.min(x, start.x);
				const top = Math.min(y, start.y);
				boxAtom.set({ left, top, width: Math.max(x, start.x) - left, height: Math.max(y, start.y) - top });
			}
		};
		const onPointerUp = (event: PointerEvent) => {
			const rect = boxAtom.get();
			start = undefined;
			boxAtom.set(undefined);
			const session = sessionAtom.get();
			if (rect === undefined || !session) {
				return;
			}
			const { nodes } = selectionAtom.get();
			const mount = transformMatrix(editedRobot(session).json.mount);
			const inside = nodesInBox(model, mount, holds(rect, canvas.getBoundingClientRect(), camera));
			const adding = event.metaKey || event.ctrlKey || event.shiftKey;
			selectionAtom.set({ nodes: adding ? withoutNested(model, [...nodes, ...inside]) : inside, part: undefined });
		};
		canvas.addEventListener('pointerdown', onPointerDown);
		canvas.addEventListener('pointermove', onPointerMove);
		canvas.addEventListener('pointerup', onPointerUp);
		return () => {
			if (buttons && hasMouseButtons(controls)) {
				controls.mouseButtons = buttons;
			}
			boxAtom.set(undefined);
			canvas.removeEventListener('pointerdown', onPointerDown);
			canvas.removeEventListener('pointermove', onPointerMove);
			canvas.removeEventListener('pointerup', onPointerUp);
		};
	}, [on, get, model]);
	return null;
}
