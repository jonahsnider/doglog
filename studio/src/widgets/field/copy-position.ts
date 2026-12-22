import type { Position } from './measurements';
import type { FieldSize } from './geometry';
import { useHotkey } from '@tanstack/react-hotkeys';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useCopyToClipboard, useIsMounted } from 'usehooks-ts';
import type { MenuEntry, MenuPoint } from '@/components/app-context-menu';
import { useWidgetMenu } from '@/panes/widget-menu';
import {
	type FieldCoordinates,
	type FieldPoint,
	type FieldView,
	isOnField,
	toBlueWall,
} from '@/widgets/field/geometry';

type Coordinate = FieldPoint & { z?: number };
// The menu can rerender while it is open, even while the field's camera or orientation moves.
const menuPositions = new WeakMap<MenuPoint, Coordinate | undefined>();

/**
 * Copies `x, y, z` from the field menu or the hovered position on ⌘C (Ctrl+C), sharing the readout's success feedback.
 */
function useCopyPosition(pointer: Coordinate | undefined, enabled: boolean) {
	const [, copy] = useCopyToClipboard();
	const isMounted = useIsMounted();
	const [copied, setCopied] = useState(false);
	const copiedTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => () => clearTimeout(copiedTimer.current), []);
	const copyPosition = async ({ x, y, z = 0 }: Coordinate) => {
		if (!(await copy(`${x.toFixed(2)}, ${y.toFixed(2)}, ${z.toFixed(2)}`)) || !isMounted()) {
			return;
		}
		setCopied(true);
		clearTimeout(copiedTimer.current);
		copiedTimer.current = setTimeout(() => setCopied(false), 1200);
	};
	// Every field widget registers it, but only the hovered one is enabled
	useHotkey(
		'Mod+C',
		(event) => {
			if (pointer && !event.defaultPrevented && window.getSelection()?.isCollapsed !== false) {
				event.preventDefault();
				void copyPosition(pointer);
			}
		},
		{ enabled, conflictBehavior: 'allow', ignoreInputs: true, preventDefault: false, stopPropagation: false },
	);
	const copyMenuItems = (
		scene: HTMLElement | null,
		target: Element,
		point: MenuPoint | undefined,
		project: (point: MenuPoint) => Coordinate | undefined,
	): MenuEntry[] => {
		if (!point) {
			return [];
		}
		if (!menuPositions.has(point)) {
			// A captured pointer can be outside the scene when it opens a menu. Legend and toolbar targets aren't in it.
			const bounds = scene !== null && scene.contains(target) ? scene.getBoundingClientRect() : undefined;
			const inside =
				bounds !== undefined &&
				bounds.width > 0 &&
				bounds.height > 0 &&
				point.clientX >= bounds.left &&
				point.clientX <= bounds.right &&
				point.clientY >= bounds.top &&
				point.clientY <= bounds.bottom;
			menuPositions.set(point, inside ? project(point) : undefined);
		}
		const position = menuPositions.get(point);
		return position ? [{ label: 'Copy coordinates', onSelect: () => void copyPosition(position) }] : [];
	};
	return { copied, copyMenuItems };
}

/** Uses the rendered SVG transform, including the current pan and zoom, to resolve the point at menu opening. */
export function useCopyPosition2d(
	pointer: Coordinate | undefined,
	hovered: boolean,
	scene: RefObject<HTMLDivElement | null>,
	field: FieldView,
	coordinates: FieldCoordinates,
	snapAt: (point: FieldPoint) => Coordinate | undefined,
) {
	const fieldRef = useRef<SVGGElement>(null);
	const { copied, copyMenuItems } = useCopyPosition(pointer, hovered);
	useWidgetMenu((_binding, target, point) => ({
		contextual: copyMenuItems(scene.current, target, point, ({ clientX, clientY }) => {
			const rect = scene.current!.getBoundingClientRect();
			const snap = snapAt({ x: clientX - rect.left, y: clientY - rect.top });
			if (snap) {
				return { ...toBlueWall(snap, coordinates, field.size), z: snap.z };
			}
			const matrix = fieldRef.current?.getScreenCTM();
			if (!matrix) {
				return undefined;
			}
			const projected = field.fromSvg(new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse()));
			return isOnField(projected, field.size) ? toBlueWall(projected, coordinates, field.size) : undefined;
		}),
	}));
	return { copied, fieldRef };
}

export function usePosition3d(picked: Position | undefined, coordinates: FieldCoordinates, season: FieldSize) {
	const [pointer, setPointer] = useState<Position>();
	const [overField, setOverField] = useState(false);

	const movePointer = (point: Position | undefined) => {
		// The last position stays shown while it fades out
		if (point) {
			setPointer(point);
		}
		setOverField(point !== undefined);
	};
	const coordinatesAt = (p: Position) => ({ ...toBlueWall(p, coordinates, season), z: p.z });
	const current = picked ?? pointer;
	const point = current && coordinatesAt(current);
	const { copied, copyMenuItems } = useCopyPosition(point, overField || picked !== undefined);

	return {
		movePointer,
		readout: point,
		overField: overField || picked !== undefined,
		copied,
		copyMenuItems,
		coordinatesAt,
	};
}
