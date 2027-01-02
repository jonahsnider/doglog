// Draws the 3D field's AprilTags, from the season's family, see `@/three/field-scene`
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
import type { AprilTagFamily } from '@/three/apriltag-patterns';

/** The polycarbonate plate each tag is printed on, 10.5 inches across, in meters */
const plateSize = 10.5 * 0.0254;

/**
 * How a family's tags are printed on their sheets: the pixels in each of the tag's squares, and the sheet's size in
 * pixels and meters. The tag's black square is about 160 pixels across, and the sheet about the size of the plate, its
 * white margin wider than a square, so the ID fits below the tag without touching it.
 */
function sheetLayout({ size, squares, patterns }: AprilTagFamily) {
	const squarePixels = Math.round(160 / squares);
	const sheetPixels = Math.round(((squarePixels * squares) / size) * plateSize);
	return {
		squarePixels,
		sheetPixels,
		sheetSize: (sheetPixels / (squarePixels * squares)) * size,
		/** Tags in each row and column of the sheet of every tag */
		atlasColumns: Math.ceil(Math.sqrt(patterns.length)),
	};
}

const atlases = new Map<AprilTagFamily, MeshStandardMaterial>();

/**
 * Every tag's sheet, with its pattern and its ID below it, side by side in one texture, so a field's tags draw
 * together. Margins are white, so the smaller copies of the texture used far away don't bleed one tag into the next.
 */
function aprilTagMaterial(family: AprilTagFamily): MeshStandardMaterial {
	let atlas = atlases.get(family);
	if (atlas === undefined) {
		const { squares, patterns } = family;
		const { squarePixels, sheetPixels, atlasColumns } = sheetLayout(family);
		const payload = squares - 2;
		const canvas = document.createElement('canvas');
		canvas.width = sheetPixels * atlasColumns;
		canvas.height = sheetPixels * atlasColumns;
		const context = canvas.getContext('2d')!;
		context.fillStyle = '#fff';
		context.fillRect(0, 0, canvas.width, canvas.height);
		const tagStart = (sheetPixels - squarePixels * squares) / 2;
		const tagEnd = tagStart + squarePixels * squares;
		for (const [id, pattern] of patterns.entries()) {
			context.save();
			context.translate((id % atlasColumns) * sheetPixels, Math.floor(id / atlasColumns) * sheetPixels);
			context.fillStyle = '#000';
			context.fillRect(tagStart, tagStart, squarePixels * squares, squarePixels * squares);
			context.fillStyle = '#fff';
			for (let index = 0; index < pattern.length; index++) {
				if (pattern[index] === '1') {
					const column = (index % payload) + 1;
					const row = Math.floor(index / payload) + 1;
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
		atlases.set(family, atlas);
	}
	return atlas;
}

/**
 * A tag's sheet, facing out of the tag's +X with its top toward +Z, like WPILib's tag poses. It's lifted off the part
 * it's on, which the model's tag poses are on the face of.
 */
const aprilTagSheet = (size: number) =>
	new PlaneGeometry(size, size)
		.applyMatrix4(new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)))
		.translate(0.001, 0, 0);

/**
 * Draws a sheet with its pattern and ID on each of the field model's AprilTag nodes, see `scripts/field.ts`. They're
 * one mesh, so they take one draw call instead of one each. Without a family, ex. an extension's, there are none.
 */
export function addAprilTags(model: Object3D, family: AprilTagFamily | undefined) {
	if (!family) {
		return model;
	}
	const { sheetSize, atlasColumns } = sheetLayout(family);
	const sheetGeometry = aprilTagSheet(sheetSize);
	model.updateMatrixWorld(true);
	const toModel = model.matrixWorld.clone().invert();
	const sheets: BufferGeometry[] = [];
	model.traverse((object) => {
		const id: unknown = object.userData['aprilTag'];
		if (typeof id !== 'number' || family.patterns[id] === undefined) {
			return;
		}
		const sheet = sheetGeometry.clone().applyMatrix4(toModel.clone().multiply(object.matrixWorld));
		// The sheet's part of the texture. Its rows count down from the top, UVs up from the bottom.
		const uv = sheet.getAttribute('uv');
		const [column, row] = [id % atlasColumns, Math.floor(id / atlasColumns)];
		for (let index = 0; index < uv.count; index++) {
			uv.setXY(index, (column + uv.getX(index)) / atlasColumns, 1 - (row + 1 - uv.getY(index)) / atlasColumns);
		}
		sheets.push(sheet);
	});
	sheetGeometry.dispose();
	if (sheets.length > 0) {
		const tags = new Mesh(mergeGeometries(sheets), aprilTagMaterial(family));
		// Sheets share one mesh, including those attached to the perimeter. Pick the underlying field geometry.
		tags.userData['fieldSurface'] = false;
		model.add(tags);
		for (const sheet of sheets) {
			sheet.dispose();
		}
	}
	return model;
}
