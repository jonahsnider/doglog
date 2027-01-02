import { useSelector } from '@tanstack/react-store';
import { createAtom } from '@tanstack/store';
import { useEffect } from 'react';
import type { QuaternionTuple, Vector3Tuple } from 'three';
import type { LookDown } from '@/three/field-framing';
import type { Pane } from '@doglog/dashboards/panes/layout';
import { pickedOption } from '@doglog/dashboards/widgets/options';
import { widgetOptions } from '@doglog/dashboards/widgets/widget-info';

/** A pinhole camera in the field model's coordinates, looking along its local -Z with +Y up */
export type CameraMatch = {
	position: Vector3Tuple;
	quaternion: QuaternionTuple;
	verticalFov: number;
	aspect: number;
};

const matches = createAtom<ReadonlyMap<string, CameraMatch>>(new Map());

/** Camera matches are view state, like orbiting a field, not dashboard data. */
export function setCameraMatch(paneId: string, match: CameraMatch | undefined) {
	matches.set((current) => {
		const next = new Map(current);
		if (match) {
			next.set(paneId, match);
		} else {
			next.delete(paneId);
		}
		return next;
	});
}

const shownViews = createAtom<ReadonlyMap<string, '2d' | '3d'>>(new Map());

/**
 * Share the view a field shows, which its saved options don't have when it's picked from the field's entries. It's kept
 * while another pane is zoomed, which hides the field and cleans up its effects.
 */
export function useShareFieldView(paneId: string, view: '2d' | '3d') {
	useEffect(() => {
		shownViews.set((current) => new Map(current).set(paneId, view));
	}, [paneId, view]);
}

export function useShownFieldViews() {
	return useSelector(shownViews);
}

/** Whether a pane is a field in 3D, which a camera match needs */
export function isField3d({ id, widget }: Pane, views = shownViews.get()): boolean {
	return widget?.type === 'field' && (pickedOption(widget, widgetOptions.field.view) ?? views.get(id)) === '3d';
}

export function useCameraMatch(paneId: string) {
	return useSelector(matches, (current) => current.get(paneId));
}

/**
 * The pane's camera match, which fades out the 2D view once the field is ready. A matched camera doesn't look down
 * first, so nothing else calls `onDown`.
 */
export function useRevealedCameraMatch(
	paneId: string,
	fieldReady: boolean,
	{ active, onDown }: Pick<LookDown, 'active' | 'onDown'>,
) {
	const match = useCameraMatch(paneId);
	const reveals = match !== undefined && fieldReady && active;
	useEffect(() => {
		if (reveals) {
			onDown();
		}
	}, [reveals, onDown]);
	return match;
}
