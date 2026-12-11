// Draws a season's field from above as an SVG, the field widget's 2D field, from its 3D model, see `scripts/field.ts`.
//
// The model is rasterized from above with a depth buffer, each pixel shaded in a few steps by how its surface faces the
// light, and each color's region is traced into one path. See-through parts are drawn over the opaque ones. The staged
// game pieces are drawn on their own, where nothing is above them, so the widget can hide them. The carpet is left out,
// the widget draws its background.
import type { Document, Material, mat4, Node } from '@gltf-transform/core';
import type { InstancedMesh } from '@gltf-transform/extensions';
import { modeLab, modeLrgb, modeOklch, modeRgb, useMode as registerMode } from 'culori/fn';
import { shade as rampShade } from '../src/theme/series-palette.ts';
import { fieldMargin, type FieldSize } from '../src/widgets/field/seasons/season.ts';

/** Node holding the staged game pieces, see `stagedGamePiecesNode` in `@/three/field-scene`. three.js replaces spaces in names. */
export const stagedGamePiecesNode = 'StagedGamePieces';

/** Pixels per meter of the raster that's traced, 1 mm pixels, the finest detail the 2D field shows zoomed in */
const resolution = 1000;
/** Pixels per meter the drawing is sized at, what the 3D view's floor draws it at while the model loads */
const intrinsicResolution = 175;
/** Pixels a traced outline can move to become a straight line */
const tolerance = 0.8;
/** Square pixels a region or hole needs to be drawn, smaller ones are bolt heads and holes no one sees */
const minArea = 6;
/** Brightness steps a surface's shading is rounded to, so similar surfaces share a path */
const shadeSteps = 4;

type Vec3 = [number, number, number];
type Point = [number, number];

function normalize([x, y, up]: Vec3): Vec3 {
	const length = Math.hypot(x, y, up);
	return [x / length, y / length, up / length];
}

/** Toward the light, from above the top-left corner of the drawing, in field coordinates */
const light = normalize([-0.35, 0.45, 1]);

registerMode(modeRgb);
const lrgb = registerMode(modeLrgb);
const oklch = registerMode(modeOklch);
const lab = registerMode(modeLab);

/**
 * FIRST's red and blue, from its branding and design guidelines, in place of the pure red and blue the model's tape and
 * many CADs use
 */
const allianceColors = { red: '#ed1c24', blue: '#0066b3' };

function srgb(linear: number): number {
	const value = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
	return Math.round(Math.min(Math.max(value, 0), 1) * 255);
}

function hex(channels: readonly number[]): string {
	return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * A linear alliance red or blue shaded to `brightness`, as sRGB hex: the shade of `allianceColors` from the Astryx ramp
 * grown from it whose stop, its CIE lightness, is nearest the shaded color's, so it keeps its hue. `undefined` for
 * colors that aren't a saturated red or blue. The 3D model's alliance parts are this shade at full brightness, so they
 * match the 2D field.
 */
export function allianceShade([red, green, blue]: readonly number[], brightness = 1): string | undefined {
	const { c, h = 0 } = oklch({ mode: 'lrgb', r: red!, g: green!, b: blue! });
	const alliance = c > 0.1 && (h < 40 || h > 340) ? 'red' : c > 0.1 && h > 240 && h < 290 ? 'blue' : undefined;
	if (alliance === undefined) {
		return undefined;
	}
	const { r, g, b } = lrgb(allianceColors[alliance])!;
	const { l } = lab({ mode: 'lrgb', r: r * brightness, g: g * brightness, b: b * brightness });
	return rampShade(allianceColors[alliance], Math.round(l / 5) * 5);
}

/** A linear color shaded to `brightness`, as sRGB hex, see `allianceShade()` for alliance reds and blues */
function shadedColor(color: readonly number[], brightness: number): string {
	return allianceShade(color, brightness) ?? hex(color.map((channel) => srgb(channel * brightness)));
}

function multiply(a: mat4, b: mat4): mat4 {
	const product: mat4 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
	for (let i = 0; i < 16; i++) {
		const [column, row] = [Math.floor(i / 4), i % 4];
		product[i] = [0, 1, 2, 3].reduce((sum, k) => sum + a[k * 4 + row]! * b[column * 4 + k]!, 0);
	}
	return product;
}

/** A translation, rotation quaternion, and scale as a matrix */
function compose([tx, ty, tz]: number[], [qx, qy, qz, qw]: number[], [sx, sy, sz]: number[]): mat4 {
	const [x, y, k, w] = [qx!, qy!, qz!, qw!];
	return [
		(1 - 2 * (y * y + k * k)) * sx!,
		2 * (x * y + k * w) * sx!,
		2 * (x * k - y * w) * sx!,
		0,
		2 * (x * y - k * w) * sy!,
		(1 - 2 * (x * x + k * k)) * sy!,
		2 * (y * k + x * w) * sy!,
		0,
		2 * (x * k + y * w) * sz!,
		2 * (y * k - x * w) * sz!,
		(1 - 2 * (x * x + y * y)) * sz!,
		0,
		tx!,
		ty!,
		tz!,
		1,
	];
}

/** Where a node's mesh is drawn: once, or once for each of its instances */
function placements(node: Node): mat4[] {
	const world = node.getWorldMatrix();
	const instanced = node.getExtension<InstancedMesh>('EXT_mesh_gpu_instancing');
	if (!instanced) {
		return [world];
	}
	const [translation, rotation, scale] = ['TRANSLATION', 'ROTATION', 'SCALE'].map((name) =>
		instanced.getAttribute(name),
	);
	const count = (translation ?? rotation ?? scale)!.getCount();
	return Array.from({ length: count }, (_, i) =>
		multiply(
			world,
			compose(
				translation?.getElement(i, []) ?? [0, 0, 0],
				rotation?.getElement(i, []) ?? [0, 0, 0, 1],
				scale?.getElement(i, []) ?? [1, 1, 1],
			),
		),
	);
}

/**
 * The outlines of a mask's regions, through the middles of their pixels' edges, so stairs along a slanted edge become a
 * straight line. Regions are 4-connected: pixels touching at a corner are separate.
 */
function trace(mask: Uint8Array, width: number, height: number): Point[][] {
	const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && mask[y * width + x] === 1;
	// Edges already followed, by their start corner and direction
	const visited = new Uint8Array((width + 1) * (height + 1) * 4);
	const loops: Point[][] = [];
	// Directions: 0 right, 1 down, 2 left, 3 up
	const dx = [1, 0, -1, 0];
	const dy = [0, 1, 0, -1];
	/** Whether an edge from corner (x, y) in direction `d` has the mask on its right and outside on its left */
	const isEdge = (x: number, y: number, d: number) => {
		switch (d) {
			case 0:
				return inside(x, y) && !inside(x, y - 1);
			case 1:
				return inside(x - 1, y) && !inside(x, y);
			case 2:
				return inside(x - 1, y - 1) && !inside(x - 1, y);
			default:
				return inside(x, y - 1) && !inside(x - 1, y - 1);
		}
	};
	for (let y = 0; y < height; y++) {
		for (let x = 0; x < width; x++) {
			// A top edge starts every outer outline and hole at its top-left-most pixel edge
			if (!isEdge(x, y, 0) || visited[(y * (width + 1) + x) * 4] === 1) {
				continue;
			}
			const loop: Point[] = [];
			let [cx, cy, d] = [x, y, 0];
			do {
				visited[(cy * (width + 1) + cx) * 4 + d] = 1;
				loop.push([cx + dx[d]! / 2, cy + dy[d]! / 2]);
				cx += dx[d]!;
				cy += dy[d]!;
				// Turn toward the mask first, so regions touching at a corner stay separate
				const right = (d + 1) % 4;
				const left = (d + 3) % 4;
				if (isEdge(cx, cy, right)) {
					d = right;
				} else if (!isEdge(cx, cy, d)) {
					d = left;
				}
			} while (cx !== x || cy !== y || d !== 0);
			loops.push(loop);
		}
	}
	return loops;
}

/** Ramer–Douglas–Peucker on a closed outline */
function simplify(loop: Point[]): Point[] {
	if (loop.length < 4) {
		return loop;
	}
	// Split at the point farthest from the first, so the closed outline is two open lines
	const [fx, fy] = loop[0]!;
	let far = 0;
	let farDistance = -1;
	for (let i = 1; i < loop.length; i++) {
		const distance = (loop[i]![0] - fx) ** 2 + (loop[i]![1] - fy) ** 2;
		if (distance > farDistance) {
			farDistance = distance;
			far = i;
		}
	}
	const keep = new Uint8Array(loop.length + 1);
	keep[0] = keep[far] = keep[loop.length] = 1;
	const at = (i: number) => loop[i % loop.length]!;
	const stack: [number, number][] = [
		[0, far],
		[far, loop.length],
	];
	while (stack.length > 0) {
		const [start, end] = stack.pop()!;
		const [sx, sy] = at(start);
		const [ex, ey] = at(end);
		const length = Math.hypot(ex - sx, ey - sy) || 1;
		let worst = -1;
		let worstDistance = tolerance;
		for (let i = start + 1; i < end; i++) {
			const [px, py] = at(i);
			const distance = Math.abs((ex - sx) * (sy - py) - (sx - px) * (ey - sy)) / length;
			if (distance > worstDistance) {
				worstDistance = distance;
				worst = i;
			}
		}
		if (worst >= 0) {
			keep[worst] = 1;
			stack.push([start, worst], [worst, end]);
		}
	}
	return loop.filter((_, i) => keep[i] === 1);
}

function area(points: Point[]): number {
	let sum = 0;
	for (let i = 0; i < points.length; i++) {
		const [x1, y1] = points[i]!;
		const [x2, y2] = points[(i + 1) % points.length]!;
		sum += x1 * y2 - x2 * y1;
	}
	return Math.abs(sum) / 2;
}

/** Half a pixel */
function format(value: number): string {
	return String(Math.round(value * 2) / 2);
}

/** Outlines as path data, with relative coordinates */
function pathData(loops: Point[][]): string {
	let data = '';
	for (const loop of loops) {
		const points = simplify(loop);
		if (points.length < 3 || area(points) < minArea) {
			continue;
		}
		let [px, py] = points[0]!;
		data += `M${format(px)} ${format(py)}`;
		for (const [x, y] of points.slice(1)) {
			const relX = format(x - px);
			const relY = format(y - py);
			data += `l${relX}${relY.startsWith('-') ? relY : ` ${relY}`}`;
			[px, py] = [px + Number(relX), py + Number(relY)];
		}
		data += 'z';
	}
	return data.replaceAll(/(^|[^\d])0\./gu, '$1.').replaceAll(' -', '-');
}

/** The highest opaque surface at each pixel, and the fill drawn there, `-1` for none */
type Layer = { depth: Float32Array; labels: Int32Array };

/**
 * The model seen from above as SVGs of the field and of its staged game pieces, each covering the field and its margin
 * with blue on the left
 */
export function drawField(document: Document, size: FieldSize): { field: string; gamePieces: string } {
	const width = Math.round((size.length + fieldMargin * 2) * resolution);
	const height = Math.round((size.width + fieldMargin * 2) * resolution);
	const toPixel = ([x, y, up]: Vec3): Vec3 => [
		(x + fieldMargin) * resolution,
		// +Y is up on the field and down in the drawing
		(size.width + fieldMargin - y) * resolution,
		up,
	];
	const newLayer = (): Layer => ({
		depth: new Float32Array(width * height).fill(-Infinity),
		labels: new Int32Array(width * height).fill(-1),
	});
	const field = newLayer();
	const pieces = newLayer();
	/** See-through surfaces by fill, each with its own coverage, and the highest of them at each pixel */
	const seeThrough = new Map<number, Uint8Array>();
	const seeThroughDepth = new Float32Array(width * height).fill(-Infinity);

	/** Colors surfaces are drawn in, a material at a shading step */
	const fills: { color: string; opacity: number }[] = [];
	const fillIndex = new Map<string, number>();
	const fill = (material: Material, shade: number): number => {
		const key = `${material.getName()}:${material.getBaseColorFactor().join(',')}:${material.getAlphaMode()}:${shade}`;
		let index = fillIndex.get(key);
		if (index === undefined) {
			const [red, green, blue, alpha] = material.getBaseColorFactor();
			index = fills.length;
			fills.push({
				// Shaded from 55% to 100% of the color's brightness, never black
				color: shadedColor([red, green, blue], 0.55 + (0.45 * shade) / (shadeSteps - 1)),
				opacity: material.getAlphaMode() === 'BLEND' ? alpha : 1,
			});
			fillIndex.set(key, index);
		}
		return index;
	};

	/** A see-through fill's coverage */
	const seeThroughCover = (label: number) => {
		let cover = seeThrough.get(label);
		if (!cover) {
			cover = new Uint8Array(width * height);
			seeThrough.set(label, cover);
		}
		return cover;
	};

	/**
	 * Draws the pixels whose centers are in the triangle, where it's above what's there, in the fill of `labels` for the
	 * shading step of its normals there. `layer` is `undefined` for see-through surfaces.
	 */
	const rasterize = (
		[a, b, c]: readonly Vec3[],
		[na, nb, nc]: readonly Vec3[],
		labels: readonly number[],
		layer: Layer | undefined,
	) => {
		const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] = [toPixel(a!), toPixel(b!), toPixel(c!)];
		const doubleArea = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
		if (Math.abs(doubleArea) < 1e-9) {
			return;
		}
		const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
		const maxX = Math.min(width - 1, Math.ceil(Math.max(ax, bx, cx)));
		const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
		const maxY = Math.min(height - 1, Math.ceil(Math.max(ay, by, cy)));
		for (let py = minY; py <= maxY; py++) {
			const sy = py + 0.5;
			for (let px = minX; px <= maxX; px++) {
				const sx = px + 0.5;
				const wa = ((bx - sx) * (cy - sy) - (cx - sx) * (by - sy)) / doubleArea;
				const wb = ((cx - sx) * (ay - sy) - (ax - sx) * (cy - sy)) / doubleArea;
				const wc = 1 - wa - wb;
				if (wa < 0 || wb < 0 || wc < 0) {
					continue;
				}
				const surface = wa * az + wb * bz + wc * cz;
				const pixel = py * width + px;
				if (layer && surface <= layer.depth[pixel]!) {
					continue;
				}
				const nx = wa * na![0] + wb * nb![0] + wc * nc![0];
				const ny = wa * na![1] + wb * nb![1] + wc * nc![1];
				const nz = wa * na![2] + wb * nb![2] + wc * nc![2];
				const lit = Math.max(0, (nx * light[0] + ny * light[1] + nz * light[2]) / (Math.hypot(nx, ny, nz) || 1));
				// Lit as much as a flat surface is the brightest step
				const label = labels[Math.min(shadeSteps - 1, Math.round((lit / light[2]) * (shadeSteps - 1)))]!;
				if (layer) {
					layer.depth[pixel] = surface;
					layer.labels[pixel] = label;
				} else {
					// Kept where it's above the opaque surface, checked once that's known
					seeThroughCover(label)[pixel] = 1;
					seeThroughDepth[pixel] = Math.max(seeThroughDepth[pixel]!, surface);
				}
			}
		}
	};

	const visit = (node: Node, layer: Layer) => {
		const mesh = node.getMesh();
		for (const matrix of mesh ? placements(node) : []) {
			const transform = ([x, y, up]: number[]): Vec3 => [
				matrix[0] * x! + matrix[4] * y! + matrix[8] * up! + matrix[12],
				matrix[1] * x! + matrix[5] * y! + matrix[9] * up! + matrix[13],
				matrix[2] * x! + matrix[6] * y! + matrix[10] * up! + matrix[14],
			];
			// Turns normals, the model has no shears or uneven scales
			const turn = ([x, y, up]: number[]): Vec3 =>
				normalize([
					matrix[0] * x! + matrix[4] * y! + matrix[8] * up!,
					matrix[1] * x! + matrix[5] * y! + matrix[9] * up!,
					matrix[2] * x! + matrix[6] * y! + matrix[10] * up!,
				]);
			for (const primitive of mesh!.listPrimitives()) {
				const material = primitive.getMaterial()!;
				if (material.getName() === 'Carpet') {
					continue;
				}
				const labels = Array.from({ length: shadeSteps }, (_, shade) => fill(material, shade));
				// Game pieces are drawn opaque, over the field's see-through parts
				const target = material.getAlphaMode() === 'BLEND' && layer === field ? undefined : layer;
				const positions = primitive.getAttribute('POSITION')!;
				const normals = primitive.getAttribute('NORMAL');
				const vertices = Array.from({ length: positions.getCount() }, (_, i) => transform(positions.getElement(i, [])));
				const vertexNormals =
					normals && Array.from({ length: normals.getCount() }, (_, i) => turn(normals.getElement(i, [])));
				const indices = primitive.getIndices()?.getArray() ?? Array.from(vertices, (_, i) => i);
				for (let i = 0; i < indices.length; i += 3) {
					const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
					const a = vertices[corners[0]!]!;
					const b = vertices[corners[1]!]!;
					const c = vertices[corners[2]!]!;
					const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
					const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
					let normal = normalize([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]);
					// Seen from above whichever way it's wound
					if (normal[2] < 0) {
						normal = [-normal[0], -normal[1], -normal[2]];
					}
					// Walls are only seen edge on
					if (normal[2] < 0.02 || Number.isNaN(normal[2])) {
						continue;
					}
					// The CAD's smooth normals, so curved surfaces are shaded in bands instead of facets, facing the same way
					const shading = corners.map((index) => {
						const smooth = vertexNormals?.[index] ?? normal;
						return smooth[0] * normal[0] + smooth[1] * normal[1] + smooth[2] * normal[2] < 0
							? ([-smooth[0], -smooth[1], -smooth[2]] as Vec3)
							: smooth;
					});
					rasterize([a, b, c], shading, labels, target);
				}
			}
		}
		for (const child of node.listChildren()) {
			visit(child, node.getName() === stagedGamePiecesNode ? pieces : layer);
		}
	};
	for (const node of document.getRoot().listScenes()[0]!.listChildren()) {
		visit(node, field);
	}
	for (const cover of seeThrough.values()) {
		for (let pixel = 0; pixel < cover.length; pixel++) {
			if (cover[pixel] === 1 && seeThroughDepth[pixel]! < field.depth[pixel]!) {
				cover[pixel] = 0;
			}
		}
	}
	// Game pieces only show where they're above the field, ex. not under the barge
	for (let pixel = 0; pixel < pieces.labels.length; pixel++) {
		if (pieces.depth[pixel]! < field.depth[pixel]!) {
			pieces.labels[pixel] = -1;
		}
	}

	/** A layer's fills as paths, drawn bottom to top by their average height */
	const layerPaths = ({ depth, labels }: Layer): string[] => {
		const pixelCounts = Array.from({ length: fills.length }, () => 0);
		const heightSums = Array.from({ length: fills.length }, () => 0);
		// Each fill's bounds, so it's traced in only its part of the drawing instead of all of it
		const left = new Int32Array(fills.length).fill(width);
		const top = new Int32Array(fills.length).fill(height);
		const right = new Int32Array(fills.length).fill(-1);
		const bottom = new Int32Array(fills.length).fill(-1);
		for (let y = 0; y < height; y++) {
			for (let x = 0; x < width; x++) {
				const pixel = y * width + x;
				const label = labels[pixel]!;
				if (label >= 0) {
					pixelCounts[label]!++;
					heightSums[label]! += depth[pixel]!;
					left[label] = Math.min(left[label]!, x);
					top[label] = Math.min(top[label]!, y);
					right[label] = Math.max(right[label]!, x);
					bottom[label] = Math.max(bottom[label]!, y);
				}
			}
		}
		const drawn = fills
			.map((_, index) => ({ index, height: heightSums[index]! / pixelCounts[index]!, pixels: pixelCounts[index]! }))
			.filter(({ pixels }) => pixels > 0)
			.toSorted((a, b) => a.height - b.height);
		const order = new Int32Array(fills.length).fill(-1);
		for (const [position, { index }] of drawn.entries()) {
			order[index] = position;
		}
		return drawn.flatMap(({ index }) => {
			// Its bounds and a pixel around them, which growing it can reach
			const x0 = Math.max(0, left[index]! - 1);
			const y0 = Math.max(0, top[index]! - 1);
			const boxWidth = Math.min(width - 1, right[index]! + 1) - x0 + 1;
			const boxHeight = Math.min(height - 1, bottom[index]! + 1) - y0 + 1;
			const mask = new Uint8Array(boxWidth * boxHeight);
			for (let y = 0; y < boxHeight; y++) {
				for (let x = 0; x < boxWidth; x++) {
					mask[y * boxWidth + x] = labels[(y0 + y) * width + x0 + x] === index ? 1 : 0;
				}
			}
			// Grown a pixel under the fills drawn over it, so no background shows through the seams between them
			const grown = mask.slice();
			for (let y = 0; y < boxHeight; y++) {
				for (let x = 0; x < boxWidth; x++) {
					const box = y * boxWidth + x;
					const label = labels[(y0 + y) * width + x0 + x]!;
					if (
						mask[box] === 0 &&
						label >= 0 &&
						order[label]! > order[index]! &&
						((x > 0 && mask[box - 1] === 1) ||
							(x < boxWidth - 1 && mask[box + 1] === 1) ||
							mask[box - boxWidth] === 1 ||
							mask[box + boxWidth] === 1)
					) {
						grown[box] = 1;
					}
				}
			}
			const loops = trace(grown, boxWidth, boxHeight).map((loop) => loop.map(([x, y]): Point => [x + x0, y + y0]));
			const data = pathData(loops);
			return data ? [`<path fill="${fills[index]!.color}" d="${data}"/>`] : [];
		});
	};

	const paths = layerPaths(field);
	for (const [index, cover] of seeThrough) {
		const data = pathData(trace(cover, width, height));
		if (data) {
			const { color, opacity } = fills[index]!;
			paths.push(`<path fill="${color}" fill-opacity="${opacity.toFixed(2)}" d="${data}"/>`);
		}
	}
	const scale = intrinsicResolution / resolution;
	const svg = (content: string[]) =>
		`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(width * scale)}" height="${Math.round(height * scale)}" viewBox="0 0 ${width} ${height}" fill-rule="evenodd">${content.join('')}</svg>`;
	return { field: svg(paths), gamePieces: svg(layerPaths(pieces)) };
}
