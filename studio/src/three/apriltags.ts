// Draws the 3D field's AprilTags, from WPILib's 36h11 family, see `@/three/field-scene`
import {
	type BufferGeometry,
	CanvasTexture,
	Matrix4,
	Mesh,
	MeshStandardMaterial,
	type Object3D,
	PlaneGeometry,
	SRGBColorSpace,
	Vector3,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { aprilTagPatterns, tagSize } from '@/three/apriltag-patterns';

/** Pixels in each of the tag's squares */
const squarePixels = 20;
/**
 * The sheet a tag is printed on, about 10.5 inches across, in pixels. Its white margin is wider than a square, so the
 * ID fits below the tag without touching it.
 */
const sheetPixels = 258;
/** The sheet's size in meters */
const sheetSize = (sheetPixels / (squarePixels * 8)) * tagSize;

/** Tags in each row and column of the sheet of every tag */
const atlasColumns = Math.ceil(Math.sqrt(aprilTagPatterns.length));

let atlas: MeshStandardMaterial | undefined;

/**
 * Every tag's sheet, with its pattern and its ID below it, side by side in one texture, so a field's tags draw
 * together. Margins are white, so the smaller copies of the texture used far away don't bleed one tag into the next.
 */
function aprilTagMaterial(): MeshStandardMaterial {
	if (atlas === undefined) {
		const canvas = document.createElement('canvas');
		canvas.width = sheetPixels * atlasColumns;
		canvas.height = sheetPixels * atlasColumns;
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#fff';
		context.fillRect(0, 0, canvas.width, canvas.height);
		const tagStart = (sheetPixels - squarePixels * 8) / 2;
		const tagEnd = tagStart + squarePixels * 8;
		for (const [id, pattern] of aprilTagPatterns.entries()) {
			context.save();
			context.translate((id % atlasColumns) * sheetPixels, Math.floor(id / atlasColumns) * sheetPixels);
			context.fillStyle = '#000';
			context.fillRect(tagStart, tagStart, squarePixels * 8, squarePixels * 8);
			context.fillStyle = '#fff';
			for (let index = 0; index < pattern.length; index++) {
				if (pattern[index] === '1') {
					const column = (index % 6) + 1;
					const row = Math.floor(index / 6) + 1;
					context.fillRect(tagStart + column * squarePixels, tagStart + row * squarePixels, squarePixels, squarePixels);
				}
			}
			// Below the tag's white border, which cameras need to find it
			context.fillStyle = '#000';
			context.font = '700 28px sans-serif';
			context.textAlign = 'center';
			context.textBaseline = 'middle';
			context.fillText(String(id), sheetPixels / 2, (tagEnd + squarePixels + sheetPixels) / 2);
			context.restore();
		}
		const texture = new CanvasTexture(canvas);
		texture.colorSpace = SRGBColorSpace;
		texture.anisotropy = 8;
		// Shares the model's low-gloss look, and stays in front of the part it's on like the model's stickers
		atlas = new MeshStandardMaterial({
			map: texture,
			roughness: 1,
			polygonOffset: true,
			polygonOffsetFactor: -1,
			polygonOffsetUnits: -4,
		});
	}
	return atlas;
}

/**
 * A tag's sheet, facing out of the tag's +X with its top toward +Z, like WPILib's tag poses. It's lifted off the part
 * it's on, which the model's tag poses are on the face of.
 */
const aprilTagSheet = new PlaneGeometry(sheetSize, sheetSize)
	.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)))
	.translate(0.001, 0, 0);

/**
 * Draws a sheet with its pattern and ID on each of the field model's AprilTag nodes, see `scripts/field.ts`. They're
 * one mesh, so they take one draw call instead of one each.
 */
export function addAprilTags(model: Object3D) {
	model.updateMatrixWorld(true);
	const toModel = model.matrixWorld.clone().invert();
	const sheets: BufferGeometry[] = [];
	model.traverse((object) => {
		const id: unknown = object.userData['aprilTag'];
		if (typeof id !== 'number' || aprilTagPatterns[id] === undefined) {
			return;
		}
		const sheet = aprilTagSheet.clone().applyMatrix4(toModel.clone().multiply(object.matrixWorld));
		// The sheet's part of the texture. Its rows count down from the top, UVs up from the bottom.
		const uv = sheet.getAttribute('uv');
		const [column, row] = [id % atlasColumns, Math.floor(id / atlasColumns)];
		for (let index = 0; index < uv.count; index++) {
			uv.setXY(index, (column + uv.getX(index)) / atlasColumns, 1 - (row + 1 - uv.getY(index)) / atlasColumns);
		}
		sheets.push(sheet);
	});
	if (sheets.length > 0) {
		model.add(new Mesh(mergeGeometries(sheets), aprilTagMaterial()));
		for (const sheet of sheets) {
			sheet.dispose();
		}
	}
	return model;
}
