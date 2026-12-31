// Parts of the field's 3D drawings shared by bindings and extension overlays
import { CircleGeometry, DoubleSide, SphereGeometry } from 'three';

export const circleSegments = 64;
/** Shared by every filled circle, scale it to size */
export const unitCircle = new CircleGeometry(1, circleSegments);
/** Dots are small and unlit. Use fewer triangles to draw their silhouettes, even with every point visible. */
export const unitDot = new SphereGeometry(0.5, 16, 12);

/** Material props for a shape's light fill, which doesn't hide what's under it */
export const areaFill = (color: string, opacity: number) =>
	({ color, transparent: true, opacity: 0.2 * opacity, depthWrite: false, side: DoubleSide }) as const;
