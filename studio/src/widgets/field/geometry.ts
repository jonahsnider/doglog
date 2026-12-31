// Field widget math, in field meters with +Y up

import { fieldMargin, type FieldSize } from '@/widgets/field/seasons/season';
import type { Bounds, Zoom } from '@/widgets/field/zoom';

// Drawings use WPILib's 2026 convention: the origin is the blue alliance wall's right corner, as seen from the blue
// driver stations, +X points toward red, and +Y points left from the blue driver stations. Each season's field has its
// own size, see `@/widgets/field/seasons`.
export type { FieldSize };

/** Behind the drawing in every theme, and the 3D field's carpet */
export const fieldBackground = '#6f6f6f';

// The view shows blue on the left, so +X points right, +Y points up, and the origin is the boundary's bottom left.
// SVG coordinates are field meters with Y flipped. The image covers the field and its margin, which crops the driver
// stations, see `scripts/field.ts`.
function viewBounds(width: number, height: number) {
	return {
		x: -fieldMargin,
		y: -height - fieldMargin,
		width: width + fieldMargin * 2,
		height: height + fieldMargin * 2,
	};
}

/** A quarter-turn matrix shared by the SVG, pointer positions, and measurement labels. Points in blue-wall coordinates
 * have +Y up, while SVG points have +Y down. */
function fieldView(size: FieldSize, cos: number, sin: number, offsetX: number, offsetY: number) {
	const vertical = sin !== 0;
	const bounds = vertical ? viewBounds(size.width, size.length) : viewBounds(size.length, size.width);
	return {
		size,
		bounds,
		vertical,
		aspectRatio: bounds.width / bounds.height,
		viewBox: `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`,
		transform: `matrix(${cos} ${sin} ${-sin} ${cos} ${offsetX} ${offsetY})`,
		toSvg: ({ x, y }: FieldPoint): FieldPoint => ({
			x: cos * x + sin * y + offsetX,
			y: sin * x - cos * y + offsetY,
		}),
		fromSvg: ({ x, y }: FieldPoint): FieldPoint => ({
			x: cos * (x - offsetX) + sin * (y - offsetY),
			y: sin * (x - offsetX) - cos * (y - offsetY),
		}),
	};
}

export type FieldView = ReturnType<typeof fieldView>;

/** Views by orientation and field size, kept so each widget's view stays the same object between renders */
const fieldViews = new Map<string, FieldView>();

export function orientedField(orientation: string | undefined, size: FieldSize): FieldView {
	const { length, width } = size;
	const key = `${orientation}:${length}:${width}`;
	let view = fieldViews.get(key);
	if (!view) {
		view =
			orientation === 'red-left'
				? fieldView(size, -1, 0, length, -width)
				: orientation === 'blue-top'
					? fieldView(size, 0, 1, 0, -length)
					: orientation === 'red-top'
						? fieldView(size, 0, -1, width, 0)
						: fieldView(size, 1, 0, 0, 0);
		fieldViews.set(key, view);
	}
	return view;
}

/** The field widget's box, which spans the widget, and the legend over its top-left corner, in pixels */
/** Pixels between the unzoomed field and the widget's edges where the legend and chips don't keep it from them */
const edgeMargin = 8;

/** The field's box and what floats over it: the legend in its top-left corner, and chips along its bottom */
export type FieldBox = {
	width: number;
	height: number;
	legendWidth: number;
	legendHeight: number;
	bottomInset: number;
};

export type ResizingFieldBox = FieldBox & { framing?: { bounds: Bounds; view: Bounds } };

/**
 * Move the field in pixels by the same fraction of the remaining distance as the divider.
 * Start at the last frame because the legend and controls can wrap, changing the destination mid-slide.
 */
export function resizeField(
	bounds: Bounds,
	previous: ResizingFieldBox,
	box: FieldBox,
	axis: 'width' | 'height',
	end: number,
): ResizingFieldBox {
	const start = previous[axis];
	const progress = (box[axis] - start) / (end - start);
	if (previous.width <= 0 || previous.height <= 0 || end <= 0 || !(progress >= 0 && progress < 1)) {
		return box;
	}
	const initial = previous.framing?.bounds === bounds ? previous.framing.view : fieldLayout(bounds, previous).view;
	const to = { ...box, [axis]: end };
	const final = fieldLayout(bounds, to).view;
	const mix = (x: number, y: number) => x + (y - x) * progress;
	const first = previous.width / initial.width;
	const last = to.width / final.width;
	const scale = mix(first, last);
	const view = {
		x: mix(initial.x * first, final.x * last) / scale,
		y: mix(initial.y * first, final.y * last) / scale,
		width: box.width / scale,
		height: box.height / scale,
	};
	return { ...box, framing: { bounds, view } };
}

/**
 * The view box that fills `box`, and the `area` of the box beside the legend or under it, whichever fits a bigger field,
 * above the chips and inside a margin, in pixels. Unzoomed, `bounds` fit in the area, centered on the widget where there's room, so the
 * legend only moves the field as far as it needs. The rest of the box, including under the legend and chips, is left for
 * zooming into.
 */
export function fieldLayout(
	bounds: Bounds,
	{ width, height, legendWidth, legendHeight, bottomInset }: FieldBox,
): { view: Bounds; area: { left: number; top: number; width: number; height: number } } {
	const left = Math.max(legendWidth, edgeMargin);
	const top = Math.max(legendHeight, edgeMargin);
	const beside = {
		left,
		top: edgeMargin,
		width: width - left - edgeMargin,
		height: height - edgeMargin - bottomInset,
	};
	const under = { left: edgeMargin, top, width: width - 2 * edgeMargin, height: height - top - bottomInset };
	const pixelsPerUnit = (area: typeof beside) => Math.min(area.width / bounds.width, area.height / bounds.height);
	const area = pixelsPerUnit(beside) >= pixelsPerUnit(under) ? beside : under;
	if (pixelsPerUnit(area) <= 0) {
		return { view: bounds, area };
	}
	const unitsPerPixel = 1 / pixelsPerUnit(area);
	const halfField = bounds.width / unitsPerPixel / 2;
	const centerX = Math.min(Math.max(width / 2, area.left + halfField), area.left + area.width - halfField);
	const centerY = area.top + area.height / 2;
	return {
		view: {
			x: bounds.x + bounds.width / 2 - centerX * unitsPerPixel,
			y: bounds.y + bounds.height / 2 - centerY * unitsPerPixel,
			width: width * unitsPerPixel,
			height: height * unitsPerPixel,
		},
		area,
	};
}

/**
 * What the 2D view shows: the blue-wall point at the center of its box, and how many meters each pixel spans. The 3D
 * view looks at the same when switching views, see `@/widgets/field/shared-view`, and looks down at it while the
 * camera moves between them, see `LookDown` in `@/three/field-framing`.
 */
export type TopView = { center: FieldPoint; metersPerPixel: number };

/** What the 2D view of `field` shows in `box`, with the view box `view` and `zoom`, or `undefined` before it's laid out */
export function topViewOf(field: FieldView, view: Bounds, zoom: Zoom, box: FieldBox): TopView | undefined {
	if (box.width === 0 || box.height === 0) {
		return undefined;
	}
	const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
	return {
		center: field.fromSvg({ x: (center.x - zoom.x) / zoom.scale, y: (center.y - zoom.y) / zoom.scale }),
		metersPerPixel: view.width / box.width / zoom.scale,
	};
}

/** The zoom that has the 2D view of `field` in `box`, with the view box `view`, show `top`, see `topViewOf()` */
export function zoomShowing(field: FieldView, view: Bounds, box: FieldBox, { center, metersPerPixel }: TopView): Zoom {
	const scale = view.width / box.width / metersPerPixel;
	const point = field.toSvg(center);
	return { scale, x: view.x + view.width / 2 - point.x * scale, y: view.y + view.height / 2 - point.y * scale };
}

/**
 * The convention poses are logged in. `blue-wall` is WPILib 2026's, which drawings use. `center` is WPILib 2027's: the
 * origin is the field's center, and the axes are turned a half turn, so +X points toward blue.
 */
export type FieldCoordinates = 'blue-wall' | 'center';

/** Rotates SVG content in `center` coordinates into `blue-wall` ones, inside the flip that makes +Y point up */
export function coordinatesTransform(coordinates: FieldCoordinates, { length, width }: FieldSize): string | undefined {
	return coordinates === 'center' ? `translate(${length / 2} ${width / 2}) rotate(180)` : undefined;
}

/** Converts between a point in `coordinates` and a `blue-wall` one, the same either way since it's a half turn */
export function toBlueWall(point: FieldPoint, coordinates: FieldCoordinates, { length, width }: FieldSize): FieldPoint {
	return coordinates === 'center' ? { x: length / 2 - point.x, y: width / 2 - point.y } : point;
}

/** Whether a blue-wall point is on the field */
export function isOnField({ x, y }: FieldPoint, { length, width }: FieldSize): boolean {
	return x >= 0 && x <= length && y >= 0 && y <= width;
}

/** Counterclockwise angle on screen of the +X axis poses are logged in, in radians, ex. 0 when it points right */
export function xAxisAngle(field: FieldView, coordinates: FieldCoordinates): number {
	const origin = field.toSvg(toBlueWall({ x: 0, y: 0 }, coordinates, field.size));
	const end = field.toSvg(toBlueWall({ x: 1, y: 0 }, coordinates, field.size));
	// SVG +Y points down
	return Math.atan2(origin.y - end.y, end.x - origin.x);
}

/**
 * The coordinates a robot running `version` of WPILib logs poses in, from its `/Robot/WPILibVersion`. WPILib switched
 * to `center` after 2027's alpha releases, and older versions don't publish theirs.
 */
export function wpilibCoordinates(version: unknown): FieldCoordinates {
	if (typeof version !== 'string') {
		return 'blue-wall';
	}
	const year = Number(version.split('.')[0]);
	return year > 2027 || (year === 2027 && !version.includes('alpha')) ? 'center' : 'blue-wall';
}

/** Stroke width of lines on the field in meters, so they zoom with the field like robots do */
export const strokeWidth = 0.08;

/** Shared 2D and 3D marker proportions. The diameter is in meters; everything else is in dot diameters. */
export const pointMarker = {
	diameter: 0.25,
	outlineWidth: 0.05,
	shaftRadius: 0.11,
	shaftLength: 1.36,
	arrowheadRadius: 0.34,
	arrowLength: 2.1,
} as const;

export function toDegrees(radians: number): number {
	return (radians * 180) / Math.PI;
}

/** Places SVG content at a field point, turned by `heading` in radians */
export function placeAt({ x, y }: FieldPoint, heading = 0): string {
	return `translate(${x} ${y}) rotate(${toDegrees(heading)})`;
}

/** The `points` of an SVG polyline or polygon through field points */
export function svgPoints(points: readonly FieldPoint[]): string {
	return points.map(({ x, y }) => `${x},${y}`).join(' ');
}

export type MeasureTool = 'distance' | 'angle';

export type FieldPoint = { x: number; y: number };

/** `to` moved to the nearest 45° line through `from`, keeping its distance */
export function snapTo45(from: FieldPoint, to: FieldPoint): FieldPoint {
	const step = Math.PI / 4;
	const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
	const length = Math.hypot(to.x - from.x, to.y - from.y);
	return { x: from.x + Math.cos(angle) * length, y: from.y + Math.sin(angle) * length };
}
