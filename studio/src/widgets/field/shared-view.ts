import { useEffect, useState } from 'react';
import { type FieldBox, type FieldView, topViewOf, zoomShowing } from '@/widgets/field/geometry';
import { fieldView, saveFieldView } from './saved-view';
import type { Bounds, Zoom } from '@/widgets/field/zoom';

function sameZoom(a: Zoom, b: Zoom): boolean {
	return Math.abs(a.scale - b.scale) < 1e-9 && Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
}

/** Adopt the last view once laid out. Only share after moving, so returning to 3D keeps its exact orbit. */
export function useShared2dView(
	paneId: string,
	field: FieldView,
	view: Bounds,
	box: FieldBox,
	zoom: Zoom,
	zoomTo: (zoom: Zoom) => Zoom,
) {
	const [adopted, setAdopted] = useState<Zoom>();
	const [moved, setMoved] = useState(false);
	if (adopted === undefined && box.width > 0 && box.height > 0) {
		const shared = fieldView(paneId).shared?.view;
		setAdopted(shared === undefined ? zoom : zoomTo(zoomShowing(field, view, box, shared)));
	} else if (adopted !== undefined && !moved && !sameZoom(zoom, adopted)) {
		setMoved(true);
	}
	const { scale, x, y } = zoom;
	const { x: left, y: top, width, height } = view;
	useEffect(() => {
		if (moved && box.width > 0 && box.height > 0) {
			const shown = scale > 1 ? topViewOf(field, { x: left, y: top, width, height }, { scale, x, y }, box) : undefined;
			// A deliberate 2D move takes precedence over the old follow target.
			saveFieldView(paneId, { follow: undefined, shared: { from: '2d', view: shown } });
		}
	}, [paneId, moved, box, field, left, top, width, height, scale, x, y]);
}
