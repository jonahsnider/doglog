// World-sized point markers and 3D heading arrows for the field widget
import { Line } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useLayoutEffect, useMemo, useRef } from 'react';
import {
	BackSide,
	DynamicDrawUsage,
	FrontSide,
	type InstancedMesh,
	LatheGeometry,
	Matrix4,
	Quaternion,
	SphereGeometry,
	Vector2,
	Vector3,
} from 'three';
import type { Value } from '@/data/samples';
import { fieldPoseMatrix, floorOffset, isPose, items } from '@/three/field-poses';
import { seeThrough } from '@/three/see-through';
import { useThemeColor } from '@/three/theme';
import { pointMarker } from '@/widgets/field/geometry';

const { diameter: pointDiameter, outlineWidth, shaftRadius, shaftLength, arrowheadRadius, arrowLength } = pointMarker;
/** Don't draw a line to the floor for points less than this many meters above it */
const minTetherHeight = 0.05;
// The dots are small and unlit. Use fewer triangles to draw their silhouettes, even with every point visible.
const pointOutline = new SphereGeometry(0.5, 16, 12);
const pointFill = pointOutline.clone().scale(1 - 2 * outlineWidth, 1 - 2 * outlineWidth, 1 - 2 * outlineWidth);
const markerScale = new Vector3().setScalar(pointDiameter);
const noRotation = new Quaternion();
const arrowAxis = new Vector3(0, 1, 0);
const headingArrow = new LatheGeometry([
	new Vector2(shaftRadius, 0),
	new Vector2(shaftRadius, shaftLength),
	new Vector2(arrowheadRadius, shaftLength),
	new Vector2(0, arrowLength),
]);
/** A larger profile draws the outline from its back faces. Both shafts start inside the dot. */
const headingOutline = new LatheGeometry([
	new Vector2(shaftRadius + outlineWidth, 0),
	new Vector2(shaftRadius + outlineWidth, shaftLength),
	new Vector2(arrowheadRadius + outlineWidth, shaftLength),
	new Vector2(0, arrowLength + 0.12),
]);

/** Where each point is drawn, with the rotation of its heading arrow if it's a pose */
function markers(value: Value) {
	return items(value).map((item) => {
		const matrix = fieldPoseMatrix(item);
		const center = new Vector3().setFromMatrixPosition(matrix);
		center.setZ(center.z === 0 ? floorOffset : center.z);
		return {
			center,
			onFloor: center.z >= 0 && center.z <= minTetherHeight,
			heading: isPose(item)
				? new Quaternion().setFromUnitVectors(arrowAxis, new Vector3(1, 0, 0).transformDirection(matrix))
				: undefined,
		};
	});
}

/** Each binding has a single fill and outline draw for its dots and another pair for its arrows. */
function MarkerMeshes({
	points,
	color,
	outline,
	opacity,
	arrows = false,
}: {
	points: ReturnType<typeof markers>;
	color: string;
	outline: string;
	opacity: number;
	arrows?: boolean;
}) {
	const fill = useRef<InstancedMesh>(null);
	const rim = useRef<InstancedMesh>(null);
	const invalidate = useThree((state) => state.invalidate);
	// Keep the existing buffers when the sample size changes within this bucket.
	const capacity = 2 ** Math.ceil(Math.log2(points.length));
	useLayoutEffect(() => {
		const position = new Vector3();
		const matrix = new Matrix4();
		const filled = fill.current!;
		const outlined = rim.current!;
		for (let index = 0; index < points.length; index++) {
			const { center, heading, onFloor } = points[index]!;
			position.set(center.x, center.y, center.z + (onFloor ? pointDiameter / 2 : 0));
			matrix.compose(position, arrows ? (heading ?? noRotation) : noRotation, markerScale);
			filled.setMatrixAt(index, matrix);
			outlined.setMatrixAt(index, matrix);
		}
		for (const mesh of [filled, outlined]) {
			mesh.count = points.length;
			mesh.instanceMatrix.needsUpdate = true;
			// Three computes fresh bounds before culling, including when the cloud moves out of its old bounds.
			mesh.boundingSphere = null;
		}
		invalidate();
	}, [points, arrows, invalidate]);
	return (
		<>
			<instancedMesh
				ref={fill}
				args={[arrows ? headingArrow : pointFill, undefined, capacity]}
				instanceMatrix-usage={DynamicDrawUsage}
			>
				<meshBasicMaterial key={opacity} color={color} toneMapped={false} {...seeThrough(opacity)} />
			</instancedMesh>
			<instancedMesh
				ref={rim}
				args={[arrows ? headingOutline : pointOutline, undefined, capacity]}
				instanceMatrix-usage={DynamicDrawUsage}
			>
				<meshBasicMaterial
					key={opacity}
					color={outline}
					side={arrows ? FrontSide : BackSide}
					toneMapped={false}
					{...seeThrough(opacity)}
				/>
			</instancedMesh>
		</>
	);
}

export function FieldPoints({
	value,
	color,
	cssOutline,
	opacity,
}: {
	value: Value;
	color: string;
	cssOutline: string;
	opacity: number;
}) {
	// oxlint-disable-next-line studio/no-manual-memo -- React Compiler doesn't memoize this on its own
	const points = useMemo(() => markers(value), [value]);
	const outline = useThemeColor(cssOutline);
	const headings = points.filter(({ heading }) => heading !== undefined);
	const tethers = points.flatMap(({ center }) =>
		center.z > minTetherHeight ? [center, center.clone().setZ(floorOffset)] : [],
	);
	return (
		<group>
			{points.length > 0 && <MarkerMeshes points={points} color={color} outline={outline} opacity={opacity} />}
			{headings.length > 0 && (
				<MarkerMeshes points={headings} color={color} outline={outline} opacity={opacity} arrows />
			)}
			{tethers.length > 0 && (
				<Line segments points={tethers} color={color} lineWidth={1} transparent opacity={0.4 * opacity} />
			)}
		</group>
	);
}
