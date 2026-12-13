// The part of the field a field widget's 2D and 3D views show, so switching views keeps it, see the widget-field spec
import { useEffect, useState } from 'react';
import { type FieldBox, type FieldView, type TopView, topViewOf, zoomShowing } from '@/widgets/field/geometry';
import type { Bounds, Zoom } from '@/widgets/field/zoom';

/**
 * What the view the user last moved shows, by pane. The 3D view shares what it shows while it's shown, since the 2D
 * view appears before it closes. The 2D view only shares once the user moves it, so going back to 3D without moving it
 * keeps the 3D camera exactly where it was. `undefined` from 2D is the whole field.
 */
const views = new Map<string, { from: '2d' | '3d'; view: TopView | undefined }>();

export function sharedView(paneId: string) {
	return views.get(paneId);
}

/** Shares what the 3D view shows */
export function share3dView(paneId: string, view: TopView) {
	views.set(paneId, { from: '3d', view });
}

function sameZoom(a: Zoom, b: Zoom): boolean {
	return Math.abs(a.scale - b.scale) < 1e-9 && Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}

/**
 * Zooms the 2D view to what the pane's field last showed once it's laid out, and shares what it shows once the user
 * moves it, see `views`
 */
export function useShared2dView(
	paneId: string,
	field: FieldView,
	view: Bounds,
	box: FieldBox,
	zoom: Zoom,
	zoomTo: (zoom: Zoom) => Zoom,
) {
	/** The zoom it started at, once it's laid out */
	const [adopted, setAdopted] = useState<Zoom>();
	const [moved, setMoved] = useState(false);
	if (adopted === undefined && box.width > 0 && box.height > 0) {
		const shared = views.get(paneId)?.view;
		setAdopted(shared === undefined ? zoom : zoomTo(zoomShowing(field, view, box, shared)));
	} else if (adopted !== undefined && !moved && !sameZoom(zoom, adopted)) {
		setMoved(true);
	}
	const shown = moved && zoom.scale > 1 ? topViewOf(field, view, zoom, box) : undefined;
	useEffect(() => {
		if (moved) {
			views.set(paneId, { from: '2d', view: shown });
		}
	});
}
