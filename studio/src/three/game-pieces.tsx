import type { GamePiece } from '@doglog/dashboards/widgets/field/roles';
import { useThree } from '@react-three/fiber';
import { useLayoutEffect, useRef } from 'react';
import {
	BoxGeometry,
	CylinderGeometry,
	DynamicDrawUsage,
	ExtrudeGeometry,
	type InstancedMesh,
	Path,
	Shape,
	SphereGeometry,
	TorusGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Value } from '@/data/samples';
import { fieldPoseMatrix, items } from '@/three/field-poses';
import { seeThrough } from '@/three/see-through';
import { pieces } from '@/widgets/field/game-pieces';

const { fuel, algae, note, coral, cone, cube } = pieces;
const pipe = new Shape();
pipe.absarc(0, 0, coral.radius, 0, 2 * Math.PI, false);
const hole = new Path();
hole.absarc(0, 0, coral.radius - 0.006, 0, 2 * Math.PI, true);
pipe.holes.push(hole);

const geometry = {
	fuel: new SphereGeometry(fuel.radius, 20, 12),
	algae: new SphereGeometry(algae.radius, 24, 16),
	note: new TorusGeometry(note.radius, note.tube, 12, 40),
	coral: new ExtrudeGeometry(pipe, { depth: coral.length, bevelEnabled: false }).center().rotateY(Math.PI / 2),
	cube: new BoxGeometry(cube.width, cube.width, cube.height),
	cone: mergeGeometries([
		new BoxGeometry(cone.width, cone.width, 0.02).translate(0, 0, 0.01 - cone.height / 2),
		new CylinderGeometry(0.02, 0.09, cone.height - 0.02, 24).rotateX(Math.PI / 2).translate(0, 0, 0.01),
	]),
};

// A single draw call even for an array of hundreds of pieces.
export function GamePieces({ piece, value, opacity }: { piece: GamePiece; value: Value; opacity: number }) {
	const mesh = useRef<InstancedMesh>(null);
	const invalidate = useThree((state) => state.invalidate);
	const count = items(value).length;
	const capacity = 2 ** Math.ceil(Math.log2(Math.max(1, count)));
	useLayoutEffect(() => {
		const instances = mesh.current!;
		items(value).forEach((item, index) => {
			instances.setMatrixAt(index, fieldPoseMatrix(item, piece));
		});
		instances.count = count;
		instances.instanceMatrix.needsUpdate = true;
		instances.boundingSphere = null;
		invalidate();
	}, [value, piece, count, invalidate]);
	return (
		<instancedMesh ref={mesh} args={[geometry[piece], undefined, capacity]} instanceMatrix-usage={DynamicDrawUsage}>
			<meshStandardMaterial key={opacity} color={pieces[piece].color} {...seeThrough(opacity)} />
		</instancedMesh>
	);
}
